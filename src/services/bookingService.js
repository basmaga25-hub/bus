import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch,
  where
} from 'firebase/firestore';
import { db } from './firebase';
import { isBookingOpenNow, scheduleAppliesToDate } from '../utils/scheduleUtils';

const AVAILABLE_BUSES_TTL_MS = 20 * 1000;
const STUDENT_BOOKING_TTL_MS = 15 * 1000;

const availableBusesCache = new Map();
const studentBookingCache = new Map();
const availableBusesInFlight = new Map();
const studentBookingInFlight = new Map();

function getAvailableBusesCacheKey({ bookingType, serviceDate, routeName, routeCode, onlyOpenNow }) {
  return [
    String(bookingType || ''),
    String(serviceDate || ''),
    String(routeName || ''),
    String(routeCode || ''),
    String(Boolean(onlyOpenNow))
  ].join('::');
}

function getStudentBookingDocId(studentId, bookingType, serviceDate) {
  return `${String(studentId || '').trim()}_${String(bookingType || '').trim()}_${String(serviceDate || '').trim()}`;
}

function getStudentBookingCacheKey(studentId, bookingType, serviceDate) {
  return getStudentBookingDocId(studentId, bookingType, serviceDate);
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

function normalizeRouteText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function invalidateBookingReadCaches() {
  availableBusesCache.clear();
  studentBookingCache.clear();
}

function invalidateStudentBookingCache(studentId, bookingType, serviceDate) {
  const key = getStudentBookingCacheKey(studentId, bookingType, serviceDate);
  studentBookingCache.delete(key);
}

export async function fetchAvailableBuses({ bookingType, serviceDate, routeName, routeCode, onlyOpenNow = true }) {
  const cacheKey = getAvailableBusesCacheKey({ bookingType, serviceDate, routeName, routeCode, onlyOpenNow });
  const cached = readMapCache(availableBusesCache, cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const inFlight = availableBusesInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = (async () => {
    const schedulesRef = collection(db, 'busSchedules');

    const schedulesQuery = query(
      schedulesRef,
      where('bookingType', '==', bookingType),
      where('isActive', '==', true)
    );

    const scheduleSnap = await getDocs(schedulesQuery);

    const options = scheduleSnap.docs
      .map((item) => {
        const payload = { id: item.id, ...item.data() };
        const bookedCount = Number(payload.bookedCount || 0);
        const capacity = Number(payload.capacity || 0);

        return {
          ...payload,
          bookedCount,
          availableSeats: Math.max(0, capacity - bookedCount)
        };
      })
      .filter((item) => {
        const scheduleRouteCode = String(item.routeCode || '').trim();
        const selectedRouteCode = String(routeCode || '').trim();

        // Route code is the most stable identifier. If both sides have it, rely on it.
        if (selectedRouteCode && scheduleRouteCode) {
          if (
            scheduleRouteCode !== selectedRouteCode &&
            !scheduleRouteCode.includes(selectedRouteCode) &&
            !selectedRouteCode.includes(scheduleRouteCode)
          ) {
            return false;
          }

          return true;
        }

        const scheduleRouteName = normalizeRouteText(item.routeName);
        const selectedRouteName = normalizeRouteText(routeName);

        if (selectedRouteName && scheduleRouteName) {
          if (
            scheduleRouteName !== selectedRouteName &&
            !scheduleRouteName.includes(selectedRouteName) &&
            !selectedRouteName.includes(scheduleRouteName)
          ) {
            return false;
          }
        }

        return true;
      })
      .filter((item) => scheduleAppliesToDate(item, serviceDate))
      .filter((item) => (onlyOpenNow ? isBookingOpenNow(item, serviceDate) : true))
      .filter((item) => item.availableSeats > 0)
      .sort((a, b) => String(a.departureTime || '').localeCompare(String(b.departureTime || '')));

    writeMapCache(availableBusesCache, cacheKey, options, AVAILABLE_BUSES_TTL_MS);
    return options;
  })();

  availableBusesInFlight.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (availableBusesInFlight.get(cacheKey) === requestPromise) {
      availableBusesInFlight.delete(cacheKey);
    }
  }
}

export async function fetchStudentBooking({ studentId, bookingType, serviceDate }) {
  const cacheKey = getStudentBookingCacheKey(studentId, bookingType, serviceDate);
  const cached = readMapCache(studentBookingCache, cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const inFlight = studentBookingInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = (async () => {
    const bookingDocId = getStudentBookingDocId(studentId, bookingType, serviceDate);
    const bookingRef = doc(db, 'busBookings', bookingDocId);
    const bookingSnap = await getDoc(bookingRef);
    if (bookingSnap.exists()) {
      const payload = { id: bookingSnap.id, ...bookingSnap.data() };
      writeMapCache(studentBookingCache, cacheKey, payload, STUDENT_BOOKING_TTL_MS);
      return payload;
    }

    // Backward compatibility: old bookings may exist with random IDs.
    const bookingsRef = collection(db, 'busBookings');
    const bookingQuery = query(
      bookingsRef,
      where('studentId', '==', String(studentId)),
      where('bookingType', '==', bookingType),
      where('serviceDate', '==', serviceDate)
    );

    const snapshot = await getDocs(bookingQuery);
    if (snapshot.empty) {
      writeMapCache(studentBookingCache, cacheKey, null, STUDENT_BOOKING_TTL_MS);
      return null;
    }

    const legacyBookingDoc = snapshot.docs[0];
    const payload = { id: legacyBookingDoc.id, ...legacyBookingDoc.data() };
    writeMapCache(studentBookingCache, cacheKey, payload, STUDENT_BOOKING_TTL_MS);
    return payload;
  })();

  studentBookingInFlight.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (studentBookingInFlight.get(cacheKey) === requestPromise) {
      studentBookingInFlight.delete(cacheKey);
    }
  }
}

export async function cancelStudentBooking({ studentId, bookingType, serviceDate }) {
  const existingBooking = await fetchStudentBooking({ studentId, bookingType, serviceDate });

  if (!existingBooking) {
    throw new Error('BOOKING_NOT_FOUND');
  }

  const bookingRef = doc(db, 'busBookings', existingBooking.id);
  const scheduleRef = doc(db, 'busSchedules', String(existingBooking.scheduleId));

  await runTransaction(db, async (transaction) => {
    const bookingSnap = await transaction.get(bookingRef);
    if (!bookingSnap.exists()) {
      throw new Error('BOOKING_NOT_FOUND');
    }

    const scheduleSnap = await transaction.get(scheduleRef);
    transaction.delete(bookingRef);

    if (scheduleSnap.exists()) {
      transaction.update(scheduleRef, {
        bookedCount: increment(-1),
        updatedAt: serverTimestamp()
      });
    }
  });

  invalidateStudentBookingCache(studentId, bookingType, serviceDate);
  availableBusesCache.clear();

  return existingBooking;
}

export async function submitBusBooking({ student, scheduleId, bookingType, serviceDate }) {
  const scheduleRef = doc(db, 'busSchedules', scheduleId);
  const bookingRef = doc(db, 'busBookings', getStudentBookingDocId(student.studentId, bookingType, serviceDate));

  await runTransaction(db, async (transaction) => {
    const scheduleSnap = await transaction.get(scheduleRef);

    if (!scheduleSnap.exists()) {
      throw new Error('SCHEDULE_NOT_FOUND');
    }

    const schedule = scheduleSnap.data();
    const capacity = Number(schedule.capacity || 0);

    if (!schedule.isActive) {
      throw new Error('SCHEDULE_CLOSED');
    }

    if (!scheduleAppliesToDate(schedule, serviceDate) || !isBookingOpenNow(schedule, serviceDate)) {
      throw new Error('BOOKING_NOT_OPEN');
    }

    const bookingSnap = await transaction.get(bookingRef);
    if (bookingSnap.exists()) {
      throw new Error('ALREADY_BOOKED');
    }

    const bookedCount = Number(schedule.bookedCount || 0);

    if (bookedCount >= capacity) {
      throw new Error('NO_SEATS');
    }

    transaction.set(bookingRef, {
      studentId: String(student.studentId),
      fullName: student.fullName,
      phoneNumber: student.phoneNumber,
      program: student.program,
      route: student.route,
      routeCode: student.routeCode,
      bookingType,
      serviceDate,
      scheduleId,
      busName: schedule.busName || null,
      scheduleRouteName: schedule.routeName || null,
      departureTime: schedule.departureTime || null,
      createdAt: serverTimestamp()
    });

    transaction.update(scheduleRef, {
      bookedCount: increment(1),
      updatedAt: serverTimestamp()
    });
  });

  invalidateBookingReadCaches();
}

export async function cleanupOldBusBookingsBeforeDate(serviceDate) {
  const cutoffDate = String(serviceDate || '').trim();
  if (!cutoffDate) {
    return { deletedCount: 0 };
  }

  const bookingsRef = collection(db, 'busBookings');
  const oldBookingsQuery = query(bookingsRef, where('serviceDate', '<', cutoffDate));
  const snapshot = await getDocs(oldBookingsQuery);

  if (snapshot.empty) {
    return { deletedCount: 0 };
  }

  const batchSize = 400;
  for (let index = 0; index < snapshot.docs.length; index += batchSize) {
    const batch = writeBatch(db);
    const chunk = snapshot.docs.slice(index, index + batchSize);
    for (const docItem of chunk) {
      batch.delete(docItem.ref);
    }
    await batch.commit();
  }

  invalidateBookingReadCaches();

  return { deletedCount: snapshot.size };
}
