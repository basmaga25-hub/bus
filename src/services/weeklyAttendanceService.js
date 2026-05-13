import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import { db } from './firebase';

const ACTIVE_WEEKLY_WINDOW_TTL_MS = 60 * 1000;
const STUDENT_ATTENDANCE_TTL_MS = 30 * 1000;

let activeWeeklyWindowCache = {
  value: null,
  expiresAt: 0
};

let activeWeeklyWindowInFlight = null;

const studentAttendanceCache = new Map();
const studentAttendanceInFlight = new Map();

function getStudentAttendanceCacheKey(studentId, weekKey) {
  return `${String(studentId || '').trim()}::${String(weekKey || '').trim()}`;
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

function writeStudentAttendanceCache(studentId, weekKey, value) {
  const key = getStudentAttendanceCacheKey(studentId, weekKey);
  studentAttendanceCache.set(key, {
    value,
    expiresAt: Date.now() + STUDENT_ATTENDANCE_TTL_MS
  });
}

function readStudentAttendanceCache(studentId, weekKey) {
  const key = getStudentAttendanceCacheKey(studentId, weekKey);
  const cached = studentAttendanceCache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    if (cached) {
      studentAttendanceCache.delete(key);
    }
    return { hit: false, value: null };
  }

  return { hit: true, value: cached.value };
}

function invalidateActiveWeeklyWindowCache() {
  activeWeeklyWindowCache = {
    value: null,
    expiresAt: 0
  };
}

function toJsDate(value) {
  if (!value) {
    return null;
  }

  if (typeof value.toDate === 'function') {
    return value.toDate();
  }

  const asDate = new Date(value);
  return Number.isNaN(asDate.getTime()) ? null : asDate;
}

function buildWeekKey(config) {
  if (config?.weekKey) {
    return String(config.weekKey);
  }

  const startDate = toJsDate(config?.startDate);
  const endDate = toJsDate(config?.endDate);

  if (!startDate || !endDate) {
    return null;
  }

  const start = startDate.toISOString().slice(0, 10);
  const end = endDate.toISOString().slice(0, 10);
  return `${start}_${end}`;
}

export async function fetchActiveWeeklyWindow({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = readCache(activeWeeklyWindowCache);
    if (cached.hit) {
      return cached.value;
    }

    if (activeWeeklyWindowInFlight) {
      return activeWeeklyWindowInFlight;
    }
  }

  const requestPromise = (async () => {
    const windowRef = doc(db, 'weeklyWindows', 'active');
    const snapshot = await getDoc(windowRef);

    if (!snapshot.exists()) {
      writeCache(activeWeeklyWindowCache, null, ACTIVE_WEEKLY_WINDOW_TTL_MS);
      return null;
    }

    const data = snapshot.data();
    const closesAt = toJsDate(data.closesAt);

    const normalized = {
      ...data,
      weekKey: buildWeekKey(data),
      closesAt,
      isOpen: Boolean(data.isOpen),
      mixedRouteCodes: Array.isArray(data.mixedRouteCodes) ? data.mixedRouteCodes : []
    };

    writeCache(activeWeeklyWindowCache, normalized, ACTIVE_WEEKLY_WINDOW_TTL_MS);
    return normalized;
  })();

  activeWeeklyWindowInFlight = requestPromise;
  try {
    return await requestPromise;
  } finally {
    if (activeWeeklyWindowInFlight === requestPromise) {
      activeWeeklyWindowInFlight = null;
    }
  }
}

export async function hasStudentWeeklyAttendance(studentId, weekKey) {
  if (!studentId || !weekKey) {
    return false;
  }

  const attendanceRef = doc(db, 'weeklyAttendances', `${studentId}_${weekKey}`);
  const attendanceSnap = await getDoc(attendanceRef);
  return attendanceSnap.exists();
}

export async function fetchStudentWeeklyAttendance(studentId, weekKey) {
  if (!studentId || !weekKey) {
    return null;
  }

  const cached = readStudentAttendanceCache(studentId, weekKey);
  if (cached.hit) {
    return cached.value;
  }

  const inFlightKey = getStudentAttendanceCacheKey(studentId, weekKey);
  const inFlight = studentAttendanceInFlight.get(inFlightKey);
  if (inFlight) {
    return inFlight;
  }

  const requestPromise = (async () => {
    const attendanceRef = doc(db, 'weeklyAttendances', `${studentId}_${weekKey}`);
    const attendanceSnap = await getDoc(attendanceRef);

    if (!attendanceSnap.exists()) {
      writeStudentAttendanceCache(studentId, weekKey, null);
      return null;
    }

    const payload = attendanceSnap.data();
    writeStudentAttendanceCache(studentId, weekKey, payload);
    return payload;
  })();

  studentAttendanceInFlight.set(inFlightKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (studentAttendanceInFlight.get(inFlightKey) === requestPromise) {
      studentAttendanceInFlight.delete(inFlightKey);
    }
  }
}

export async function submitStudentWeeklyAttendance({
  student,
  weekKey,
  selectedDays,
  daySelections,
  selectedGender,
  weekLabel
}) {
  const attendanceRef = doc(db, 'weeklyAttendances', `${student.studentId}_${weekKey}`);
  const existing = await getDoc(attendanceRef);

  const batch = writeBatch(db);

  if (existing.exists()) {
    batch.set(
      attendanceRef,
      {
        selectedDays,
        daySelections: Array.isArray(daySelections) ? daySelections : [],
        selectedGender: selectedGender || '',
        weekLabel: weekLabel || null,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } else {
    batch.set(attendanceRef, {
      studentId: String(student.studentId),
      fullName: student.fullName,
      phoneNumber: student.phoneNumber,
      route: student.route,
      routeCode: student.routeCode,
      program: student.program,
      weekKey,
      weekLabel: weekLabel || null,
      selectedDays,
      daySelections: Array.isArray(daySelections) ? daySelections : [],
      selectedGender: selectedGender || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }

  await batch.commit();
  writeStudentAttendanceCache(student.studentId, weekKey, {
    studentId: String(student.studentId),
    fullName: student.fullName,
    phoneNumber: student.phoneNumber,
    route: student.route,
    routeCode: student.routeCode,
    program: student.program,
    weekKey,
    weekLabel: weekLabel || null,
    selectedDays,
    daySelections: Array.isArray(daySelections) ? daySelections : [],
    selectedGender: selectedGender || ''
  });
  invalidateActiveWeeklyWindowCache();
}