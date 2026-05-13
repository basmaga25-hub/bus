import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where
} from 'firebase/firestore';
import { db } from './firebase';
import { scheduleAppliesToDate } from '../utils/scheduleUtils';

const ATTENDANCE_INSIGHTS_TTL_MS = 5 * 60 * 1000;
const WEEKLY_WINDOW_TTL_MS = 5 * 60 * 1000;
const BOOKING_CONTROL_TTL_MS = 5 * 60 * 1000;
const BUS_BOOKING_INSIGHTS_TTL_MS = 45 * 1000;
const SCHEDULES_BY_TYPE_TTL_MS = 60 * 1000;

let attendanceInsightsCache = {
  value: null,
  expiresAt: 0
};

let weeklyWindowConfigCache = {
  value: null,
  expiresAt: 0
};

let bookingControlConfigCache = {
  value: null,
  expiresAt: 0
};

const busBookingInsightsCache = new Map();
const schedulesByTypeCache = new Map();

let attendanceInsightsInFlight = null;
const busBookingInsightsInFlight = new Map();
const schedulesByTypeInFlight = new Map();

function createSchedulesByTypeCacheKey({ bookingType, serviceDate }) {
  return `${String(bookingType || '')}::${String(serviceDate || '')}`;
}

function readMapCache(cacheMap, key) {
  const cached = cacheMap.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    if (cached) {
      cacheMap.delete(key);
    }

    return { hit: false, value: null };
  }

  return { hit: true, value: cached.value };
}

function writeMapCache(cacheMap, key, value, ttlMs) {
  cacheMap.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

function invalidateSchedulesByTypeCache() {
  schedulesByTypeCache.clear();
}

function invalidateBusBookingInsightsCache() {
  busBookingInsightsCache.clear();
}

function readCache(cacheEntry) {
  const now = Date.now();
  if (!cacheEntry || cacheEntry.expiresAt <= now) {
    return { hit: false, value: null };
  }

  return { hit: true, value: cacheEntry.value };
}

function writeCache(cacheEntry, value, ttlMs) {
  cacheEntry.value = value;
  cacheEntry.expiresAt = Date.now() + ttlMs;
}

function invalidateAttendanceInsightsCache() {
  attendanceInsightsCache = { value: null, expiresAt: 0 };
}

function invalidateWeeklyWindowConfigCache() {
  weeklyWindowConfigCache = { value: null, expiresAt: 0 };
}

function invalidateBookingControlConfigCache() {
  bookingControlConfigCache = { value: null, expiresAt: 0 };
}

function normalizeRouteKey(item) {
  return `${item.routeCode || 'NO_CODE'}::${item.route || 'بدون خط'}`;
}

async function deleteDocsInBatches(docRefs) {
  const refs = Array.isArray(docRefs) ? docRefs : [];
  const batchSize = 400;

  for (let index = 0; index < refs.length; index += batchSize) {
    const batch = writeBatch(db);
    const chunk = refs.slice(index, index + batchSize);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

function getWeekSortValue(weekKey) {
  const normalized = String(weekKey || '').trim();
  const startPart = normalized.split('_')[0] || '';
  const date = new Date(startPart);
  if (!Number.isNaN(date.getTime())) {
    return date.getTime();
  }

  return 0;
}

function getNormalizedDaySelections(record) {
  const explicitSelections = Array.isArray(record?.daySelections) ? record.daySelections : [];
  if (explicitSelections.length > 0) {
    return explicitSelections
      .filter((item) => item?.dayName)
      .map((item) => ({
        dayName: item.dayName,
        route: item.route || record.route || 'بدون خط',
        routeCode: item.routeCode || record.routeCode || '---'
      }));
  }

  const selectedDays = Array.isArray(record?.selectedDays) ? record.selectedDays : [];
  return selectedDays.map((dayName) => ({
    dayName,
    route: record.route || 'بدون خط',
    routeCode: record.routeCode || '---'
  }));
}

export async function fetchAttendanceInsights({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(attendanceInsightsCache);
    if (cached.hit) {
      return cached.value;
    }

    if (attendanceInsightsInFlight) {
      return attendanceInsightsInFlight;
    }
  }

  const requestPromise = (async () => {
    const attendanceRef = collection(db, 'weeklyAttendances');
    const snapshot = await getDocs(attendanceRef);
    const records = snapshot.docs.map((docItem) => ({ id: docItem.id, ...docItem.data() }));

    const routeMap = new Map();

    for (const record of records) {
      const studentId = String(record.studentId || '');
      const daySelections = getNormalizedDaySelections(record);
      const routeSeenByStudent = new Set();

      for (const daySelection of daySelections) {
        const routeKey = normalizeRouteKey(daySelection);
        if (!routeMap.has(routeKey)) {
          routeMap.set(routeKey, {
            routeKey,
            routeName: daySelection.route || 'بدون خط',
            routeCode: daySelection.routeCode || '---',
            studentSet: new Set(),
            records: []
          });
        }

        const routeBucket = routeMap.get(routeKey);
        routeBucket.studentSet.add(studentId);

        if (!routeSeenByStudent.has(routeKey)) {
          routeBucket.records.push(record);
          routeSeenByStudent.add(routeKey);
        }
      }
    }

    const routeSummary = Array.from(routeMap.values()).map((item) => ({
      routeKey: item.routeKey,
      routeName: item.routeName,
      routeCode: item.routeCode,
      studentCount: item.studentSet.size,
      records: item.records
    }));

    routeSummary.sort((a, b) => b.studentCount - a.studentCount);
    writeCache(attendanceInsightsCache, routeSummary, ATTENDANCE_INSIGHTS_TTL_MS);

    return routeSummary;
  })();

  attendanceInsightsInFlight = requestPromise;

  try {
    return await requestPromise;
  } finally {
    if (attendanceInsightsInFlight === requestPromise) {
      attendanceInsightsInFlight = null;
    }
  }
}

export async function deleteAttendanceByWeekKey(weekKey) {
  const normalizedWeekKey = String(weekKey || '').trim();
  if (!normalizedWeekKey) {
    return { deletedCount: 0 };
  }

  const attendanceRef = collection(db, 'weeklyAttendances');
  const attendanceQuery = query(attendanceRef, where('weekKey', '==', normalizedWeekKey));
  const snapshot = await getDocs(attendanceQuery);

  if (snapshot.empty) {
    return { deletedCount: 0 };
  }

  await deleteDocsInBatches(snapshot.docs.map((item) => item.ref));
  invalidateAttendanceInsightsCache();
  return { deletedCount: snapshot.size };
}

export async function deleteAllAttendanceRecords() {
  const attendanceRef = collection(db, 'weeklyAttendances');
  const snapshot = await getDocs(attendanceRef);

  if (snapshot.empty) {
    return { deletedCount: 0 };
  }

  await deleteDocsInBatches(snapshot.docs.map((item) => item.ref));
  invalidateAttendanceInsightsCache();
  return { deletedCount: snapshot.size };
}

export async function cleanupOldAttendanceRecords({ keepLatestWeeks = 2 } = {}) {
  const rawKeep = Number(keepLatestWeeks);
  const normalizedKeep = Number.isFinite(rawKeep) ? Math.max(0, rawKeep) : 0;
  const attendanceRef = collection(db, 'weeklyAttendances');
  const snapshot = await getDocs(attendanceRef);

  if (snapshot.empty) {
    return { deletedCount: 0, deletedWeeks: [] };
  }

  const docs = snapshot.docs;
  const weekKeysSet = new Set();

  for (const docItem of docs) {
    const data = docItem.data();
    const weekKey = String(data.weekKey || '').trim();
    if (weekKey) {
      weekKeysSet.add(weekKey);
    }
  }

  const weekKeys = Array.from(weekKeysSet).sort((a, b) => getWeekSortValue(b) - getWeekSortValue(a));
  const weeksToDelete = new Set(weekKeys.slice(normalizedKeep));

  if (weeksToDelete.size === 0) {
    return { deletedCount: 0, deletedWeeks: [] };
  }

  const refsToDelete = docs
    .filter((docItem) => weeksToDelete.has(String(docItem.data().weekKey || '').trim()))
    .map((docItem) => docItem.ref);

  await deleteDocsInBatches(refsToDelete);
  invalidateAttendanceInsightsCache();

  return {
    deletedCount: refsToDelete.length,
    deletedWeeks: Array.from(weeksToDelete)
  };
}

export function buildRouteDaysSummary(routeRecords, selectedRouteCode) {
  const dayMap = new Map();
  const normalizedSelectedRouteCode = String(selectedRouteCode || '').trim();

  for (const record of routeRecords) {
    const daySelections = getNormalizedDaySelections(record);
    const studentId = String(record.studentId || '');

    for (const daySelection of daySelections) {
      const dayName = daySelection.dayName;
      const routeCode = String(daySelection.routeCode || '').trim();
      if (normalizedSelectedRouteCode && routeCode !== normalizedSelectedRouteCode) {
        continue;
      }

      if (!dayMap.has(dayName)) {
        dayMap.set(dayName, {
          dayName,
          studentSet: new Set(),
          students: []
        });
      }

      const dayBucket = dayMap.get(dayName);
      if (!dayBucket.studentSet.has(studentId)) {
        dayBucket.studentSet.add(studentId);
        dayBucket.students.push(record);
      }
    }
  }

  return Array.from(dayMap.values()).map((item) => ({
    dayName: item.dayName,
    studentCount: item.studentSet.size,
    students: item.students
  }));
}

export async function fetchBusBookingInsights(serviceDate) {
  const cacheKey = String(serviceDate || '').trim();
  const cached = readMapCache(busBookingInsightsCache, cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const inFlight = busBookingInsightsInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = (async () => {
  const schedulesRef = collection(db, 'busSchedules');
  const bookingsRef = collection(db, 'busBookings');

  const scheduleQuery = query(schedulesRef, where('isActive', '==', true));
  const bookingQuery = query(bookingsRef, where('serviceDate', '==', serviceDate));

  const [scheduleSnap, bookingSnap] = await Promise.all([getDocs(scheduleQuery), getDocs(bookingQuery)]);

  const schedules = scheduleSnap.docs
    .map((docItem) => ({ id: docItem.id, ...docItem.data() }))
    .filter((item) => scheduleAppliesToDate(item, serviceDate));
  const bookings = bookingSnap.docs.map((docItem) => ({ id: docItem.id, ...docItem.data() }));

  const bookingsBySchedule = new Map();
  for (const booking of bookings) {
    const key = String(booking.scheduleId || '');
    if (!bookingsBySchedule.has(key)) {
      bookingsBySchedule.set(key, []);
    }
    bookingsBySchedule.get(key).push(booking);
  }

  const schedulesWithStats = schedules.map((schedule) => {
    const scheduleBookings = bookingsBySchedule.get(String(schedule.id)) || [];
    const capacity = Number(schedule.capacity || 0);
    const bookedCount = Number(schedule.bookedCount || scheduleBookings.length || 0);

    return {
      ...schedule,
      capacity,
      bookedCount,
      availableSeats: Math.max(0, capacity - bookedCount),
      bookings: scheduleBookings
    };
  });

  const totalCapacity = schedulesWithStats.reduce((sum, item) => sum + item.capacity, 0);
  const totalBooked = schedulesWithStats.reduce((sum, item) => sum + item.bookedCount, 0);

  const result = {
    schedules: schedulesWithStats,
    totalSchedules: schedulesWithStats.length,
    totalBooked,
    totalAvailable: Math.max(0, totalCapacity - totalBooked),
    bookings
  };

  writeMapCache(busBookingInsightsCache, cacheKey, result, BUS_BOOKING_INSIGHTS_TTL_MS);
  return result;
  })();

  busBookingInsightsInFlight.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (busBookingInsightsInFlight.get(cacheKey) === requestPromise) {
      busBookingInsightsInFlight.delete(cacheKey);
    }
  }
}

export async function createBusSchedule({
  bookingType,
  busName,
  routeName,
  departureTime,
  serviceDate,
  isRecurring,
  activeDays,
  validFrom,
  validTo,
  bookingStartTime,
  bookingEndTime,
  bookingStartOffsetDays,
  bookingEndOffsetDays,
  bookingStartAt,
  bookingEndAt,
  capacity
}) {
  const schedulesRef = collection(db, 'busSchedules');

  await addDoc(schedulesRef, {
    bookingType,
    busName,
    routeName,
    departureTime,
    serviceDate: serviceDate || null,
    isRecurring: Boolean(isRecurring),
    activeDays: Array.isArray(activeDays) ? activeDays : [],
    validFrom: validFrom || null,
    validTo: validTo || null,
    bookingStartTime: bookingStartTime || null,
    bookingEndTime: bookingEndTime || null,
    bookingStartOffsetDays: Number(bookingStartOffsetDays || 0),
    bookingEndOffsetDays: Number(bookingEndOffsetDays || 0),
    bookingStartAt,
    bookingEndAt,
    capacity: Number(capacity),
    bookedCount: 0,
    isActive: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  invalidateSchedulesByTypeCache();
  invalidateBusBookingInsightsCache();
}

export async function fetchSchedulesByType({ bookingType, serviceDate }) {
  const cacheKey = createSchedulesByTypeCacheKey({ bookingType, serviceDate });
  const cached = readMapCache(schedulesByTypeCache, cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const inFlight = schedulesByTypeInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = (async () => {
  const schedulesRef = collection(db, 'busSchedules');

  const schedulesQuery = query(schedulesRef, where('bookingType', '==', bookingType));
  const snapshot = await getDocs(schedulesQuery);

  const result = snapshot.docs
    .map((docItem) => ({ id: docItem.id, ...docItem.data() }))
    .filter((item) => {
      if (!serviceDate) {
        return true;
      }

      return scheduleAppliesToDate(item, serviceDate);
    })
    .sort((a, b) => {
      const byDate = String(b.serviceDate || '').localeCompare(String(a.serviceDate || ''));
      if (byDate !== 0) {
        return byDate;
      }

      return String(a.departureTime || '').localeCompare(String(b.departureTime || ''));
    });

  writeMapCache(schedulesByTypeCache, cacheKey, result, SCHEDULES_BY_TYPE_TTL_MS);
  return result;
  })();

  schedulesByTypeInFlight.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (schedulesByTypeInFlight.get(cacheKey) === requestPromise) {
      schedulesByTypeInFlight.delete(cacheKey);
    }
  }
}

export async function updateBusSchedule(scheduleId, payload) {
  const scheduleRef = doc(db, 'busSchedules', scheduleId);

  await updateDoc(scheduleRef, {
    ...payload,
    updatedAt: serverTimestamp()
  });

  invalidateSchedulesByTypeCache();
  invalidateBusBookingInsightsCache();
}

export async function deleteBusSchedule(scheduleId) {
  const scheduleRef = doc(db, 'busSchedules', scheduleId);
  const bookingsRef = collection(db, 'busBookings');
  const bookingsSnapshot = await getDocs(query(bookingsRef, where('scheduleId', '==', String(scheduleId || ''))));

  if (!bookingsSnapshot.empty) {
    await deleteDocsInBatches(bookingsSnapshot.docs.map((item) => item.ref));
  }

  await deleteDoc(scheduleRef);
  invalidateSchedulesByTypeCache();
  invalidateBusBookingInsightsCache();

  return {
    deletedBookingsCount: bookingsSnapshot.size
  };
}

export async function toggleBusScheduleActive(scheduleId, isActive) {
  const scheduleRef = doc(db, 'busSchedules', scheduleId);
  await updateDoc(scheduleRef, {
    isActive,
    updatedAt: serverTimestamp()
  });

  invalidateSchedulesByTypeCache();
  invalidateBusBookingInsightsCache();
}

function toValidDate(value) {
  if (!value) {
    return null;
  }

  if (typeof value.toDate === 'function') {
    return value.toDate();
  }

  const asDate = new Date(value);
  return Number.isNaN(asDate.getTime()) ? null : asDate;
}

function buildWeekKey(startDate, endDate) {
  const start = String(startDate || '').slice(0, 10);
  const end = String(endDate || '').slice(0, 10);
  if (!start || !end) {
    return null;
  }

  return `${start}_${end}`;
}

export async function fetchWeeklyWindowConfig({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(weeklyWindowConfigCache);
    if (cached.hit) {
      return cached.value;
    }
  }

  const activeRef = doc(db, 'weeklyWindows', 'active');
  const snapshot = await getDoc(activeRef);

  if (!snapshot.exists()) {
    writeCache(weeklyWindowConfigCache, null, WEEKLY_WINDOW_TTL_MS);
    return null;
  }

  const payload = snapshot.data();
  const normalized = {
    ...payload,
    startDate: payload.startDate || null,
    endDate: payload.endDate || null,
    closesAt: toValidDate(payload.closesAt),
    openDays: Array.isArray(payload.openDays) ? payload.openDays : [],
    mixedRouteCodes: Array.isArray(payload.mixedRouteCodes) ? payload.mixedRouteCodes : []
  };

  writeCache(weeklyWindowConfigCache, normalized, WEEKLY_WINDOW_TTL_MS);
  return normalized;
}

export async function saveWeeklyWindowConfig({
  weekLabel,
  startDate,
  endDate,
  openDays,
  mixedRouteCodes,
  closesAt,
  isOpen
}) {
  const activeRef = doc(db, 'weeklyWindows', 'active');

  await setDoc(activeRef, {
    weekLabel,
    startDate,
    endDate,
    weekKey: buildWeekKey(startDate, endDate),
    openDays,
    mixedRouteCodes: Array.isArray(mixedRouteCodes) ? mixedRouteCodes : [],
    closesAt,
    isOpen,
    updatedAt: serverTimestamp()
  });

  invalidateWeeklyWindowConfigCache();
}

export async function deleteWeeklyWindowConfig() {
  const activeRef = doc(db, 'weeklyWindows', 'active');
  await deleteDoc(activeRef);
  invalidateWeeklyWindowConfigCache();
}

export async function fetchBookingControlConfig({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(bookingControlConfigCache);
    if (cached.hit) {
      return cached.value;
    }
  }

  const controlRef = doc(db, 'bookingControls', 'active');
  const snapshot = await getDoc(controlRef);

  if (!snapshot.exists()) {
    const fallback = {
      mode: 'auto',
      manualServiceDate: '',
      earlyEnabled: true,
      lateEnabled: true,
      autoCleanupOldBookings: true
    };

    writeCache(bookingControlConfigCache, fallback, BOOKING_CONTROL_TTL_MS);
    return fallback;
  }

  const payload = snapshot.data();
  const normalized = {
    mode: payload.mode === 'manual' ? 'manual' : 'auto',
    manualServiceDate: String(payload.manualServiceDate || ''),
    earlyEnabled: payload.earlyEnabled !== false,
    lateEnabled: payload.lateEnabled !== false,
    autoCleanupOldBookings: payload.autoCleanupOldBookings !== false
  };

  writeCache(bookingControlConfigCache, normalized, BOOKING_CONTROL_TTL_MS);
  return normalized;
}

export async function saveBookingControlConfig({
  mode,
  manualServiceDate,
  earlyEnabled,
  lateEnabled,
  autoCleanupOldBookings
}) {
  const controlRef = doc(db, 'bookingControls', 'active');

  await setDoc(controlRef, {
    mode: mode === 'manual' ? 'manual' : 'auto',
    manualServiceDate: mode === 'manual' ? String(manualServiceDate || '') : '',
    earlyEnabled: Boolean(earlyEnabled),
    lateEnabled: Boolean(lateEnabled),
    autoCleanupOldBookings: autoCleanupOldBookings !== false,
    updatedAt: serverTimestamp()
  });

  invalidateBookingControlConfigCache();
}

export async function resetBusBookingsAndCounters(bookingType) {
  const normalizedBookingType = String(bookingType || '').trim();
  const allowedBookingTypes = ['early', 'late'];
  if (normalizedBookingType && !allowedBookingTypes.includes(normalizedBookingType)) {
    throw new Error('INVALID_BOOKING_TYPE');
  }

  const bookingsRef = collection(db, 'busBookings');
  const schedulesRef = collection(db, 'busSchedules');

  const schedulesSnapshot = normalizedBookingType
    ? await getDocs(query(schedulesRef, where('bookingType', '==', normalizedBookingType)))
    : await getDocs(query(schedulesRef, where('bookingType', 'in', allowedBookingTypes)));
  const scheduleIdsForType = new Set(schedulesSnapshot.docs.map((docItem) => String(docItem.id || '').trim()));

  const bookingsSnapshot = await getDocs(bookingsRef);
  const bookingRefs = bookingsSnapshot.docs
    .filter((docItem) => {
      if (!normalizedBookingType) {
        return true;
      }

      const data = docItem.data() || {};
      const docBookingType = String(data.bookingType || '').trim();
      const docScheduleId = String(data.scheduleId || '').trim();
      return docBookingType === normalizedBookingType || scheduleIdsForType.has(docScheduleId);
    })
    .map((docItem) => docItem.ref);

  if (bookingRefs.length > 0) {
    await deleteDocsInBatches(bookingRefs);
  }

  const scheduleDocs = schedulesSnapshot.docs;
  const batchSize = 350;
  for (let index = 0; index < scheduleDocs.length; index += batchSize) {
    const chunk = scheduleDocs.slice(index, index + batchSize);
    const batch = writeBatch(db);

    for (const scheduleDoc of chunk) {
      batch.update(scheduleDoc.ref, {
        bookedCount: 0,
        updatedAt: serverTimestamp()
      });
    }

    await batch.commit();
  }

  invalidateBusBookingInsightsCache();
  invalidateSchedulesByTypeCache();

  return {
    deletedBookingsCount: bookingRefs.length,
    resetSchedulesCount: scheduleDocs.length
  };
}
