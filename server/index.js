import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApps, initializeApp as initializeFirebaseApp } from 'firebase/app';
import { addDoc, collection, doc, getDoc, getDocs, getFirestore, query, setDoc, where, writeBatch } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

const PORT = Number(process.env.PORT || 4000);
const HOST = String(process.env.HOST || '0.0.0.0').trim();
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'ChangeMeNow!').trim();
const ADMIN_JWT_SECRET = String(process.env.ADMIN_JWT_SECRET || 'CHANGE_THIS_SECRET_IN_PRODUCTION').trim();
const ADMIN_JWT_EXPIRES_IN = String(process.env.ADMIN_JWT_EXPIRES_IN || '8h').trim();
const EXTERNAL_REPORT_USERNAME = String(process.env.EXTERNAL_REPORT_USERNAME || 'report').trim().toLowerCase();
const EXTERNAL_REPORT_PASSWORD = String(process.env.EXTERNAL_REPORT_PASSWORD || 'change_me').trim();
const EXTERNAL_REPORT_JWT_SECRET = String(process.env.EXTERNAL_REPORT_JWT_SECRET || ADMIN_JWT_SECRET).trim();
const EXTERNAL_REPORT_JWT_EXPIRES_IN = String(process.env.EXTERNAL_REPORT_JWT_EXPIRES_IN || '8h').trim();
const FRONTEND_ORIGIN = String(process.env.FRONTEND_ORIGIN || 'http://localhost:5173');
const CORS_ALLOWED_ORIGINS = String(process.env.CORS_ALLOWED_ORIGINS || FRONTEND_ORIGIN)
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);
const STUDENTS_JSON_PATH = process.env.STUDENTS_JSON_PATH
  ? path.resolve(process.env.STUDENTS_JSON_PATH)
  : path.resolve(__dirname, './data/students.json');
const ROUTES_JSON_PATH = process.env.ROUTES_JSON_PATH
  ? path.resolve(process.env.ROUTES_JSON_PATH)
  : path.resolve(__dirname, '../public/data/Routes/routes.json');
const PROGRAMS_JSON_PATH = process.env.PROGRAMS_JSON_PATH
  ? path.resolve(process.env.PROGRAMS_JSON_PATH)
  : path.resolve(__dirname, '../public/data/programs/programs.json');
const DATA_SNAPSHOT_TTL_MS = Math.max(10 * 1000, Number(process.env.DATA_SNAPSHOT_TTL_MS || 120 * 1000));
const SUPERVISOR_ACCESS_KEY = String(process.env.SUPERVISOR_ACCESS_KEY || '').trim();

const FIREBASE_CONFIG = {
  apiKey: String(process.env.FIREBASE_API_KEY || 'AIzaSyB9D4Q4IZVhZh9Bd8-wEty87cb1lkGTYy8').trim(),
  authDomain: String(process.env.FIREBASE_AUTH_DOMAIN || 'aiu-attend.firebaseapp.com').trim(),
  projectId: String(process.env.FIREBASE_PROJECT_ID || 'aiu-attend').trim(),
  storageBucket: String(process.env.FIREBASE_STORAGE_BUCKET || 'aiu-attend.firebasestorage.app').trim(),
  messagingSenderId: String(process.env.FIREBASE_MESSAGING_SENDER_ID || '25771749705').trim(),
  appId: String(process.env.FIREBASE_APP_ID || '1:25771749705:web:76d6db1025d0098ea7aa98').trim()
};

const STUDENTS_CACHE_TTL_MS = 60 * 1000;
const SUPERVISOR_ROUTE_CODE_MAX = 28;

let studentsCache = {
  value: null,
  expiresAt: 0
};

let dataSnapshotCache = new Map();

let firebaseDb = null;
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cors({
  origin(origin, callback) {
    // Allow server-to-server and health checks without Origin header.
    if (!origin) {
      callback(null, true);
      return;
    }

    if (CORS_ALLOWED_ORIGINS.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error('CORS_NOT_ALLOWED'));
  },
  credentials: false
}));
app.use(express.json({ limit: '64kb' }));

const studentLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'TOO_MANY_LOGIN_ATTEMPTS' }
});

const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'TOO_MANY_ADMIN_LOGIN_ATTEMPTS' }
});

const externalReportLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'TOO_MANY_EXTERNAL_REPORT_LOGIN_ATTEMPTS' }
});

function normalizeToAsciiDigits(value) {
  const raw = String(value || '');
  let normalized = '';

  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      normalized += char;
      continue;
    }

    // Arabic-Indic digits: ٠١٢٣٤٥٦٧٨٩
    if (code >= 0x0660 && code <= 0x0669) {
      normalized += String(code - 0x0660);
      continue;
    }

    // Eastern Arabic-Indic digits: ۰۱۲۳۴۵۶۷۸۹
    if (code >= 0x06f0 && code <= 0x06f9) {
      normalized += String(code - 0x06f0);
    }
  }

  return normalized;
}

function normalizeDigits(value) {
  return normalizeToAsciiDigits(value).replace(/\D/g, '');
}

function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeRouteCode(value) {
  const compact = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = compact.match(/^B([0-9]{1,2})$/);
  if (!match) {
    return '';
  }

  const number = Number(match[1]);
  if (!Number.isFinite(number) || number < 1 || number > SUPERVISOR_ROUTE_CODE_MAX) {
    return '';
  }

  return `B${number}`;
}

function normalizeSupervisorAttendanceType(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'go' || normalized === 'going') {
    return 'going';
  }

  if (normalized === 'return' || normalized === 'back') {
    return 'return';
  }

  if (normalized === 'early' || normalized === 'early_bus') {
    return 'early_bus';
  }

  if (normalized === 'late' || normalized === 'late_bus') {
    return 'late_bus';
  }

  return '';
}

function attendanceTypeNeedsSupervisorRouteCode(attendanceType) {
  return attendanceType === 'going' || attendanceType === 'return';
}

function normalizeSupervisorAttendanceRecord(id, payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  return {
    id: String(id || '').trim(),
    serviceDate: String(data.serviceDate || '').trim(),
    attendanceType: normalizeSupervisorAttendanceType(data.attendanceType),
    supervisorName: String(data.supervisorName || '').trim(),
    supervisorRouteCode: normalizeRouteCode(data.supervisorRouteCode),
    recordedRouteCode: normalizeRouteCode(data.recordedRouteCode || data.routeCode),
    scheduleId: String(data.scheduleId || '').trim(),
    busName: String(data.busName || '').trim(),
    departureTime: String(data.departureTime || '').trim(),
    studentId: String(data.studentId || '').trim(),
    fullName: String(data.fullName || '').trim(),
    program: String(data.program || '').trim(),
    studentRoute: String(data.studentRoute || data.route || '').trim(),
    studentRouteCode: normalizeRouteCode(data.studentRouteCode || ''),
    recordedAt: normalizeTimestampIso(data.recordedAt || data.createdAt),
    source: String(data.source || 'supervisor_scanner').trim()
  };
}

async function loadSupervisorAttendanceSnapshot(serviceDate) {
  const db = ensureFirebaseDb();
  const normalizedServiceDate = normalizeServiceDateInput(serviceDate);
  const logsSnapshot = await getDocs(
    query(collection(db, 'supervisorAttendanceLogs'), where('serviceDate', '==', normalizedServiceDate))
  );

  const records = logsSnapshot.docs.map((docItem) => normalizeSupervisorAttendanceRecord(docItem.id, docItem.data()));
  records.sort((left, right) => {
    return String(right.recordedAt || '').localeCompare(String(left.recordedAt || ''));
  });

  const byType = {
    going: 0,
    return: 0,
    early_bus: 0,
    late_bus: 0
  };

  for (const record of records) {
    const type = normalizeSupervisorAttendanceType(record.attendanceType);
    if (type && Object.prototype.hasOwnProperty.call(byType, type)) {
      byType[type] += 1;
    }
  }

  return {
    serviceDate: normalizedServiceDate,
    total: records.length,
    byType,
    records
  };
}

async function loadStudents() {
  const now = Date.now();
  if (studentsCache.value && studentsCache.expiresAt > now) {
    return studentsCache.value;
  }

  const raw = await fs.readFile(STUDENTS_JSON_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  const rows = Array.isArray(parsed) ? parsed : [];

  studentsCache = {
    value: rows,
    expiresAt: now + STUDENTS_CACHE_TTL_MS
  };

  return rows;
}

async function loadJsonArray(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function invalidateDataCaches() {
  studentsCache = {
    value: null,
    expiresAt: 0
  };

  dataSnapshotCache = new Map();
}

function ensureFirebaseDb() {
  if (firebaseDb) {
    return firebaseDb;
  }

  const app = getApps().length > 0 ? getApps()[0] : initializeFirebaseApp(FIREBASE_CONFIG);
  firebaseDb = getFirestore(app);
  return firebaseDb;
}

function extractTimestampMs(value) {
  if (!value) {
    return 0;
  }

  if (typeof value.toMillis === 'function') {
    const ms = Number(value.toMillis());
    return Number.isFinite(ms) ? ms : 0;
  }

  if (typeof value.toDate === 'function') {
    const ms = value.toDate().getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  if (typeof value === 'object' && Number.isFinite(Number(value.seconds))) {
    return Number(value.seconds) * 1000;
  }

  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function getLatestTimestampMs(record) {
  return Math.max(
    extractTimestampMs(record?.updatedAt),
    extractTimestampMs(record?.createdAt),
    extractTimestampMs(record?.submittedAt)
  );
}

function normalizeAttendanceSelections(record) {
  const daySelections = Array.isArray(record?.daySelections) ? record.daySelections : [];
  if (daySelections.length > 0) {
    return daySelections
      .filter((item) => item?.dayName)
      .map((item) => ({
        dayName: String(item.dayName || '').trim(),
        route: String(item.route || record?.route || '').trim(),
        routeCode: String(item.routeCode || record?.routeCode || '').trim(),
        gender: String(item.gender || record?.selectedGender || '').trim().toLowerCase()
      }));
  }

  const selectedDays = Array.isArray(record?.selectedDays) ? record.selectedDays : [];
  return selectedDays
    .filter(Boolean)
    .map((dayName) => ({
      dayName: String(dayName || '').trim(),
      route: String(record?.route || '').trim(),
      routeCode: String(record?.routeCode || '').trim(),
      gender: String(record?.selectedGender || '').trim().toLowerCase()
    }));
}

function toBookingSummary(record) {
  return {
    scheduleId: String(record?.scheduleId || '').trim(),
    bookingType: String(record?.bookingType || '').trim(),
    serviceDate: String(record?.serviceDate || '').trim(),
    busName: String(record?.busName || '').trim(),
    routeName: String(record?.scheduleRouteName || record?.routeName || '').trim(),
    departureTime: String(record?.departureTime || '').trim(),
    createdAtMs: getLatestTimestampMs(record)
  };
}

async function loadActivityByStudentId() {
  const db = ensureFirebaseDb();
  const [attendanceSnap, bookingSnap] = await Promise.all([
    getDocs(collection(db, 'weeklyAttendances')),
    getDocs(collection(db, 'busBookings'))
  ]);

  const activityMap = new Map();

  const ensureStudentActivity = (studentId) => {
    if (!activityMap.has(studentId)) {
      activityMap.set(studentId, {
        attendance: null,
        bookings: []
      });
    }

    return activityMap.get(studentId);
  };

  for (const docItem of attendanceSnap.docs) {
    const record = docItem.data() || {};
    const studentId = String(record?.studentId || '').trim();
    if (!studentId) {
      continue;
    }

    const activity = ensureStudentActivity(studentId);
    const candidate = {
      weekKey: String(record?.weekKey || '').trim(),
      weekLabel: String(record?.weekLabel || '').trim(),
      route: String(record?.route || '').trim(),
      routeCode: String(record?.routeCode || '').trim(),
      selectedGender: String(record?.selectedGender || '').trim().toLowerCase(),
      timestampMs: getLatestTimestampMs(record),
      selections: normalizeAttendanceSelections(record)
    };

    if (!activity.attendance || candidate.timestampMs >= Number(activity.attendance.timestampMs || 0)) {
      activity.attendance = candidate;
    }
  }

  for (const docItem of bookingSnap.docs) {
    const record = docItem.data() || {};
    const studentId = String(record?.studentId || '').trim();
    if (!studentId) {
      continue;
    }

    const activity = ensureStudentActivity(studentId);
    activity.bookings.push(toBookingSummary(record));
  }

  const activityByStudentId = {};
  for (const [studentId, activity] of activityMap.entries()) {
    const sortedBookings = [...activity.bookings].sort((left, right) => Number(right.createdAtMs || 0) - Number(left.createdAtMs || 0));
    activityByStudentId[studentId] = {
      attendance: activity.attendance,
      bookings: sortedBookings
    };
  }

  return activityByStudentId;
}

const WEEKDAY_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function normalizeServiceDateInput(value) {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }

  return new Date().toISOString().slice(0, 10);
}

function getArabicWeekday(serviceDate) {
  const matched = String(serviceDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) {
    return null;
  }

  const [, yearStr, monthStr, dayStr] = matched;
  const date = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr), 12, 0, 0, 0);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return WEEKDAY_AR[date.getDay()] || null;
}

function scheduleAppliesToDate(schedule, serviceDate) {
  if (!schedule || !serviceDate) {
    return false;
  }

  const isRecurring = Boolean(schedule.isRecurring) || (Array.isArray(schedule.activeDays) && schedule.activeDays.length > 0);
  if (!isRecurring) {
    return String(schedule.serviceDate || '') === String(serviceDate);
  }

  const dayName = getArabicWeekday(serviceDate);
  const activeDays = Array.isArray(schedule.activeDays) ? schedule.activeDays : [];
  if (!dayName || !activeDays.includes(dayName)) {
    return false;
  }

  const validFrom = String(schedule.validFrom || '').trim();
  const validTo = String(schedule.validTo || '').trim();

  if (validFrom && String(serviceDate) < validFrom) {
    return false;
  }

  if (validTo && String(serviceDate) > validTo) {
    return false;
  }

  return true;
}

function normalizeTimestampIso(value) {
  const ms = extractTimestampMs(value);
  if (!ms) {
    return '';
  }

  return new Date(ms).toISOString();
}

function normalizeScheduleRecord(id, payload) {
  const data = payload || {};
  return {
    id: String(id || '').trim(),
    bookingType: String(data.bookingType || '').trim(),
    busName: String(data.busName || '').trim(),
    routeName: String(data.routeName || '').trim(),
    departureTime: String(data.departureTime || '').trim(),
    serviceDate: String(data.serviceDate || '').trim(),
    isRecurring: Boolean(data.isRecurring),
    activeDays: Array.isArray(data.activeDays) ? data.activeDays : [],
    validFrom: String(data.validFrom || '').trim(),
    validTo: String(data.validTo || '').trim(),
    bookingStartTime: String(data.bookingStartTime || '').trim(),
    bookingEndTime: String(data.bookingEndTime || '').trim(),
    bookingStartOffsetDays: Number(data.bookingStartOffsetDays || 0),
    bookingEndOffsetDays: Number(data.bookingEndOffsetDays || 0),
    bookingStartAt: normalizeTimestampIso(data.bookingStartAt),
    bookingEndAt: normalizeTimestampIso(data.bookingEndAt),
    capacity: Number(data.capacity || 0),
    bookedCount: Number(data.bookedCount || 0),
    isActive: data.isActive !== false,
    createdAt: normalizeTimestampIso(data.createdAt),
    updatedAt: normalizeTimestampIso(data.updatedAt)
  };
}

function normalizeBookingRecord(id, payload) {
  const data = payload || {};
  return {
    id: String(id || '').trim(),
    scheduleId: String(data.scheduleId || '').trim(),
    studentId: String(data.studentId || '').trim(),
    fullName: String(data.fullName || '').trim(),
    route: String(data.route || '').trim(),
    routeCode: String(data.routeCode || '').trim(),
    bookingType: String(data.bookingType || '').trim(),
    serviceDate: String(data.serviceDate || '').trim(),
    busName: String(data.busName || '').trim(),
    routeName: String(data.scheduleRouteName || data.routeName || '').trim(),
    departureTime: String(data.departureTime || '').trim(),
    createdAt: normalizeTimestampIso(data.createdAt),
    updatedAt: normalizeTimestampIso(data.updatedAt)
  };
}

function sortSchedules(schedules) {
  return [...(Array.isArray(schedules) ? schedules : [])].sort((a, b) => {
    const byDate = String(b.serviceDate || '').localeCompare(String(a.serviceDate || ''));
    if (byDate !== 0) {
      return byDate;
    }

    return String(a.departureTime || '').localeCompare(String(b.departureTime || ''));
  });
}

function buildBookingInsightsForDate(serviceDate, schedules, bookings) {
  const filteredSchedules = schedules
    .filter((item) => item.isActive !== false)
    .filter((item) => scheduleAppliesToDate(item, serviceDate));

  const bookingsBySchedule = new Map();
  for (const booking of bookings) {
    const key = String(booking.scheduleId || '').trim();
    if (!bookingsBySchedule.has(key)) {
      bookingsBySchedule.set(key, []);
    }

    bookingsBySchedule.get(key).push(booking);
  }

  const schedulesWithStats = filteredSchedules.map((schedule) => {
    const scheduleBookings = bookingsBySchedule.get(String(schedule.id || '').trim()) || [];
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

  const totalCapacity = schedulesWithStats.reduce((sum, item) => sum + Number(item.capacity || 0), 0);
  const totalBooked = schedulesWithStats.reduce((sum, item) => sum + Number(item.bookedCount || 0), 0);

  return {
    schedules: schedulesWithStats,
    totalSchedules: schedulesWithStats.length,
    totalBooked,
    totalAvailable: Math.max(0, totalCapacity - totalBooked),
    bookings
  };
}

async function loadAdminDashboardSnapshot(serviceDate) {
  const db = ensureFirebaseDb();

  const [schedulesSnapshot, bookingsSnapshot, weeklyWindowSnapshot, bookingControlSnapshot, supervisorAttendance] = await Promise.all([
    getDocs(collection(db, 'busSchedules')),
    getDocs(query(collection(db, 'busBookings'), where('serviceDate', '==', serviceDate))),
    getDoc(doc(db, 'weeklyWindows', 'active')),
    getDoc(doc(db, 'bookingControls', 'active')),
    loadSupervisorAttendanceSnapshot(serviceDate).catch((error) => {
      console.error('Failed to load supervisor attendance logs:', error);
      return {
        serviceDate,
        total: 0,
        byType: { going: 0, return: 0, early_bus: 0, late_bus: 0 },
        records: []
      };
    })
  ]);

  const schedules = schedulesSnapshot.docs.map((docItem) => normalizeScheduleRecord(docItem.id, docItem.data()));
  const bookings = bookingsSnapshot.docs.map((docItem) => normalizeBookingRecord(docItem.id, docItem.data()));

  const earlySchedules = sortSchedules(schedules.filter((item) => item.bookingType === 'early'));
  const lateSchedules = sortSchedules(schedules.filter((item) => item.bookingType === 'late'));
  const bookingInsights = buildBookingInsightsForDate(serviceDate, schedules, bookings);

  const weeklyWindow = weeklyWindowSnapshot.exists()
    ? {
      weekLabel: String(weeklyWindowSnapshot.data()?.weekLabel || '').trim(),
      startDate: String(weeklyWindowSnapshot.data()?.startDate || '').trim(),
      endDate: String(weeklyWindowSnapshot.data()?.endDate || '').trim(),
      closesAt: normalizeTimestampIso(weeklyWindowSnapshot.data()?.closesAt),
      openDays: Array.isArray(weeklyWindowSnapshot.data()?.openDays) ? weeklyWindowSnapshot.data().openDays : [],
      mixedRouteCodes: Array.isArray(weeklyWindowSnapshot.data()?.mixedRouteCodes) ? weeklyWindowSnapshot.data().mixedRouteCodes : [],
      isOpen: weeklyWindowSnapshot.data()?.isOpen !== false
    }
    : null;

  const bookingControl = bookingControlSnapshot.exists()
    ? {
      mode: bookingControlSnapshot.data()?.mode === 'manual' ? 'manual' : 'auto',
      manualServiceDate: String(bookingControlSnapshot.data()?.manualServiceDate || '').trim(),
      earlyEnabled: bookingControlSnapshot.data()?.earlyEnabled !== false,
      lateEnabled: bookingControlSnapshot.data()?.lateEnabled !== false,
      autoCleanupOldBookings: bookingControlSnapshot.data()?.autoCleanupOldBookings !== false
    }
    : {
      mode: 'auto',
      manualServiceDate: '',
      earlyEnabled: true,
      lateEnabled: true,
      autoCleanupOldBookings: true
    };

  return {
    bookingDate: serviceDate,
    earlySchedules,
    lateSchedules,
    bookingInsights,
    supervisorAttendance,
    weeklyWindow,
    bookingControl
  };
}

async function buildDataSnapshot({ serviceDate } = {}) {
  const normalizedServiceDate = normalizeServiceDateInput(serviceDate);
  const [students, routes, programs, activityByStudentId, adminDashboard] = await Promise.all([
    loadStudents(),
    loadJsonArray(ROUTES_JSON_PATH),
    loadJsonArray(PROGRAMS_JSON_PATH),
    loadActivityByStudentId().catch((error) => {
      console.error('Failed to load activity snapshot from Firestore:', error);
      return {};
    }),
    loadAdminDashboardSnapshot(normalizedServiceDate).catch((error) => {
      console.error('Failed to load admin dashboard snapshot from Firestore:', error);
      return {
        bookingDate: normalizedServiceDate,
        earlySchedules: [],
        lateSchedules: [],
        bookingInsights: { schedules: [], totalSchedules: 0, totalBooked: 0, totalAvailable: 0, bookings: [] },
        supervisorAttendance: {
          serviceDate: normalizedServiceDate,
          total: 0,
          byType: { going: 0, return: 0, early_bus: 0, late_bus: 0 },
          records: []
        },
        weeklyWindow: null,
        bookingControl: {
          mode: 'auto',
          manualServiceDate: '',
          earlyEnabled: true,
          lateEnabled: true,
          autoCleanupOldBookings: true
        }
      };
    })
  ]);

  return {
    generatedAt: new Date().toISOString(),
    counts: {
      students: students.length,
      routes: routes.length,
      programs: programs.length,
      activeStudents: Object.keys(activityByStudentId).length
    },
    students: students.map(toAdminStudentProfile),
    routes,
    programs,
    activityByStudentId,
    adminDashboard
  };
}

function buildRouteNumbersFromSnapshot(snapshot) {
  const students = Array.isArray(snapshot?.students) ? snapshot.students : [];
  const activityByStudentId = snapshot?.activityByStudentId && typeof snapshot.activityByStudentId === 'object'
    ? snapshot.activityByStudentId
    : {};
  const studentsById = new Map();

  for (const student of students) {
    const studentId = String(student?.studentId || '').trim();
    if (studentId) {
      studentsById.set(studentId, student);
    }
  }

  const routeMap = new Map();

  for (const [studentId, studentActivity] of Object.entries(activityByStudentId)) {
    const attendance = studentActivity?.attendance;
    const selections = Array.isArray(attendance?.selections) ? attendance.selections : [];
    if (!attendance || selections.length === 0) {
      continue;
    }

    const student = studentsById.get(String(studentId || '').trim()) || {};
    const fallbackRouteName = String(student?.route || attendance?.route || 'بدون خط').trim() || 'بدون خط';
    const fallbackRouteCode = String(student?.routeCode || attendance?.routeCode || '---').trim() || '---';
    const routeSeenByStudent = new Set();

    for (const selection of selections) {
      const routeName = String(selection?.route || fallbackRouteName).trim() || fallbackRouteName;
      const routeCode = String(selection?.routeCode || fallbackRouteCode).trim() || fallbackRouteCode;
      const routeKey = `${routeCode}::${routeName}`;

      if (!routeMap.has(routeKey)) {
        routeMap.set(routeKey, {
          routeKey,
          routeName,
          routeCode,
          studentIds: new Set(),
          dayCounts: new Map()
        });
      }

      const routeBucket = routeMap.get(routeKey);
      const normalizedStudentId = String(student?.studentId || studentId || '').trim();
      if (normalizedStudentId) {
        routeBucket.studentIds.add(normalizedStudentId);
      }

      const dayName = String(selection?.dayName || '').trim();
      if (dayName && !routeSeenByStudent.has(`${routeKey}::${dayName}`)) {
        routeBucket.dayCounts.set(dayName, Number(routeBucket.dayCounts.get(dayName) || 0) + 1);
        routeSeenByStudent.add(`${routeKey}::${dayName}`);
      }
    }
  }

  const routeNumbers = Array.from(routeMap.values()).map((item) => ({
    routeKey: item.routeKey,
    routeCode: item.routeCode,
    routeName: item.routeName,
    studentCount: item.studentIds.size,
    dayNumbers: Array.from(item.dayCounts.entries())
      .map(([dayName, count]) => ({ dayName, count }))
      .sort((left, right) => Number(right.count || 0) - Number(left.count || 0))
  }));

  routeNumbers.sort((left, right) => {
    const byCount = Number(right.studentCount || 0) - Number(left.studentCount || 0);
    if (byCount !== 0) {
      return byCount;
    }

    return String(left.routeCode || '').localeCompare(String(right.routeCode || ''), 'en', { numeric: true });
  });

  return routeNumbers;
}

function buildBookingNumbersFromSnapshot(snapshot) {
  const bookingInsights = snapshot?.adminDashboard?.bookingInsights && typeof snapshot.adminDashboard.bookingInsights === 'object'
    ? snapshot.adminDashboard.bookingInsights
    : {};
  const schedules = Array.isArray(bookingInsights.schedules) ? bookingInsights.schedules : [];

  const bookingNumbers = schedules.map((schedule) => ({
    scheduleId: String(schedule?.id || '').trim(),
    bookingType: String(schedule?.bookingType || '').trim(),
    busName: String(schedule?.busName || '').trim(),
    routeName: String(schedule?.routeName || '').trim(),
    routeCode: String(schedule?.routeCode || '').trim(),
    departureTime: String(schedule?.departureTime || '').trim(),
    capacity: Number(schedule?.capacity || 0),
    bookedCount: Number(schedule?.bookedCount || 0),
    availableSeats: Number(schedule?.availableSeats || 0)
  }));

  bookingNumbers.sort((left, right) => {
    const byType = String(left.bookingType || '').localeCompare(String(right.bookingType || ''));
    if (byType !== 0) {
      return byType;
    }

    return String(left.departureTime || '').localeCompare(String(right.departureTime || ''));
  });

  return {
    totalSchedules: Number(bookingInsights.totalSchedules || bookingNumbers.length || 0),
    totalBooked: Number(bookingInsights.totalBooked || 0),
    totalAvailable: Number(bookingInsights.totalAvailable || 0),
    schedules: bookingNumbers
  };
}

async function buildExternalReportSnapshot({ serviceDate } = {}) {
  const snapshot = await loadDataSnapshot({ serviceDate });
  const routeNumbers = buildRouteNumbersFromSnapshot(snapshot);
  const bookingNumbers = buildBookingNumbersFromSnapshot(snapshot);

  return {
    generatedAt: snapshot.generatedAt,
    serviceDate: snapshot?.adminDashboard?.bookingDate || normalizeServiceDateInput(serviceDate),
    counts: {
      routes: routeNumbers.length,
      routeStudents: routeNumbers.reduce((sum, item) => sum + Number(item.studentCount || 0), 0),
      bookingSchedules: bookingNumbers.totalSchedules,
      bookedSeats: bookingNumbers.totalBooked,
      availableSeats: bookingNumbers.totalAvailable
    },
    routeNumbers,
    bookingNumbers
  };
}

async function loadDataSnapshot({ forceRefresh = false, serviceDate } = {}) {
  const now = Date.now();
  const normalizedServiceDate = normalizeServiceDateInput(serviceDate);
  const cacheKey = `serviceDate:${normalizedServiceDate}`;
  const cached = dataSnapshotCache.get(cacheKey);

  if (!forceRefresh && cached?.value && Number(cached.expiresAt || 0) > now) {
    return cached.value;
  }

  const snapshot = await buildDataSnapshot({ serviceDate: normalizedServiceDate });
  dataSnapshotCache.set(cacheKey, {
    value: snapshot,
    expiresAt: now + DATA_SNAPSHOT_TTL_MS
  });

  return snapshot;
}

function toSafeStudentProfile(student) {
  return {
    studentId: String(student.studentId || '').trim(),
    fullName: String(student.fullName || '').trim(),
    phoneNumber: String(student.phoneNumber || '').trim(),
    program: String(student.program || '').trim(),
    route: String(student.route || '').trim(),
    routeCode: String(student.routeCode || '').trim(),
    subscriptionType: String(student.subscriptionType || '').trim(),
    studentCardUrl: String(student.studentCardUrl || '').trim()
  };
}

function toAdminStudentProfile(student) {
  return {
    studentId: String(student.studentId || '').trim(),
    fullName: String(student.fullName || '').trim(),
    phoneNumber: String(student.phoneNumber || '').trim(),
    program: String(student.program || '').trim(),
    route: String(student.route || '').trim(),
    routeCode: String(student.routeCode || '').trim(),
    subscriptionType: String(student.subscriptionType || '').trim(),
    studentCardUrl: String(student.studentCardUrl || '').trim()
  };
}

function issueAdminToken() {
  return jwt.sign(
    {
      role: 'admin',
      email: ADMIN_EMAIL
    },
    ADMIN_JWT_SECRET,
    {
      expiresIn: ADMIN_JWT_EXPIRES_IN
    }
  );
}

function issueExternalReportToken() {
  return jwt.sign(
    {
      role: 'external-report',
      username: EXTERNAL_REPORT_USERNAME
    },
    EXTERNAL_REPORT_JWT_SECRET,
    {
      expiresIn: EXTERNAL_REPORT_JWT_EXPIRES_IN
    }
  );
}

function requireAdminAuth(req, res, next) {
  const authHeader = String(req.headers.authorization || '');
  const [, token] = authHeader.split(' ');

  if (!token) {
    return res.status(401).json({ message: 'ADMIN_AUTH_REQUIRED' });
  }

  try {
    const decoded = jwt.verify(token, ADMIN_JWT_SECRET);
    if (!decoded || decoded.role !== 'admin') {
      return res.status(403).json({ message: 'ADMIN_FORBIDDEN' });
    }

    req.admin = decoded;
    return next();
  } catch (_error) {
    return res.status(401).json({ message: 'INVALID_ADMIN_TOKEN' });
  }
}

function requireExternalReportAuth(req, res, next) {
  const authHeader = String(req.headers.authorization || '');
  const [, token] = authHeader.split(' ');

  if (!token) {
    return res.status(401).json({ message: 'EXTERNAL_REPORT_AUTH_REQUIRED' });
  }

  try {
    const decoded = jwt.verify(token, EXTERNAL_REPORT_JWT_SECRET);
    if (!decoded || decoded.role !== 'external-report') {
      return res.status(403).json({ message: 'EXTERNAL_REPORT_FORBIDDEN' });
    }

    req.externalReportUser = decoded;
    return next();
  } catch (_error) {
    return res.status(401).json({ message: 'INVALID_EXTERNAL_REPORT_TOKEN' });
  }
}

function requireSupervisorAccess(req, res, next) {
  if (!SUPERVISOR_ACCESS_KEY) {
    return next();
  }

  const provided = String(
    req.headers['x-supervisor-key']
    || req.query?.supervisorKey
    || ''
  ).trim();
  if (provided !== SUPERVISOR_ACCESS_KEY) {
    return res.status(401).json({ message: 'SUPERVISOR_AUTH_REQUIRED' });
  }

  return next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'auth-api' });
});

app.get('/', (_req, res) => {
  res.status(200).send('OK');
});

app.post('/api/admin/login', adminLoginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '').trim();

  if (!email || !password) {
    return res.status(400).json({ message: 'ADMIN_EMAIL_AND_PASSWORD_REQUIRED' });
  }

  if (email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ message: 'INVALID_ADMIN_CREDENTIALS' });
  }

  const token = issueAdminToken();
  return res.json({
    token,
    admin: {
      email: ADMIN_EMAIL,
      role: 'admin'
    }
  });
});

app.get('/api/admin/me', requireAdminAuth, (req, res) => {
  return res.json({
    admin: {
      email: String(req.admin?.email || ADMIN_EMAIL),
      role: 'admin'
    }
  });
});

app.post('/api/external-report/login', externalReportLoginLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ message: 'EXTERNAL_REPORT_USERNAME_AND_PASSWORD_REQUIRED' });
  }

  if (username !== EXTERNAL_REPORT_USERNAME || password !== EXTERNAL_REPORT_PASSWORD) {
    return res.status(401).json({ message: 'INVALID_EXTERNAL_REPORT_CREDENTIALS' });
  }

  const token = issueExternalReportToken();
  return res.json({
    token,
    user: {
      username: EXTERNAL_REPORT_USERNAME,
      role: 'external-report'
    }
  });
});

app.get('/api/external-report/me', requireExternalReportAuth, (req, res) => {
  return res.json({
    user: {
      username: String(req.externalReportUser?.username || EXTERNAL_REPORT_USERNAME),
      role: 'external-report'
    }
  });
});

app.get('/api/external-report/snapshot', requireExternalReportAuth, async (req, res) => {
  try {
    const serviceDate = String(req.query?.serviceDate || '').trim();
    const snapshot = await buildExternalReportSnapshot({ serviceDate });
    return res.json(snapshot);
  } catch (error) {
    console.error('External report snapshot error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.get('/api/admin/students', requireAdminAuth, async (_req, res) => {
  try {
    const students = await loadStudents();
    return res.json({
      students: students.map(toAdminStudentProfile)
    });
  } catch (error) {
    console.error('Admin students error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.get('/api/admin/data/snapshot', requireAdminAuth, async (req, res) => {
  try {
    const serviceDate = String(req.query?.serviceDate || '').trim();
    const snapshot = await loadDataSnapshot({ serviceDate });
    return res.json(snapshot);
  } catch (error) {
    console.error('Data snapshot error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.post('/api/admin/data/refresh', requireAdminAuth, async (req, res) => {
  try {
    const serviceDate = String(req.body?.serviceDate || '').trim();
    invalidateDataCaches();
    const snapshot = await loadDataSnapshot({ forceRefresh: true, serviceDate });
    return res.json({
      message: 'DATA_REFRESHED',
      generatedAt: snapshot.generatedAt,
      counts: snapshot.counts
    });
  } catch (error) {
    console.error('Data refresh error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.get('/api/supervisor/snapshot', requireSupervisorAccess, async (_req, res) => {
  try {
    const snapshot = await loadDataSnapshot();
    return res.json(snapshot);
  } catch (error) {
    console.error('Supervisor snapshot error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.get('/api/supervisor/student-card/:studentId', requireSupervisorAccess, async (req, res) => {
  try {
    const studentId = String(req.params?.studentId || '').trim();
    if (!studentId) {
      return res.status(400).json({ message: 'STUDENT_ID_REQUIRED' });
    }

    const students = await loadStudents();
    const student = students.find((item) => String(item?.studentId || '').trim() === studentId);

    const cardUrl = String(student?.studentCardUrl || '').trim();
    if (!cardUrl) {
      return res.status(404).json({ message: 'STUDENT_CARD_NOT_FOUND' });
    }

    const upstream = await fetch(cardUrl);
    if (!upstream.ok) {
      return res.status(404).json({ message: 'STUDENT_CARD_UNAVAILABLE' });
    }

    const contentType = String(upstream.headers.get('content-type') || 'image/jpeg').trim();
    const imageBuffer = Buffer.from(await upstream.arrayBuffer());

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.status(200).send(imageBuffer);
  } catch (error) {
    console.error('Supervisor student card error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.post('/api/supervisor/attendance/mark', requireSupervisorAccess, async (req, res) => {
  const studentId = normalizeDigits(req.body?.studentId || '');
  const supervisorName = String(req.body?.supervisorName || '').trim();
  const attendanceType = normalizeSupervisorAttendanceType(req.body?.attendanceType);
  const supervisorRouteCode = normalizeRouteCode(req.body?.supervisorRouteCode || '');
  const selectedScheduleId = String(req.body?.selectedScheduleId || '').trim();
  const scannedAtRaw = String(req.body?.scannedAt || '').trim();
  const serviceDate = String(req.body?.serviceDate || '').trim() || getTodayLocalDate();
  const normalizedServiceDate = normalizeServiceDateInput(serviceDate);
  const attendanceTypeNeedsSchedule = attendanceType === 'early_bus' || attendanceType === 'late_bus';

  if (!studentId || !supervisorName || !attendanceType) {
    return res.status(400).json({ message: 'SUPERVISOR_ATTENDANCE_REQUIRED_FIELDS' });
  }

  if (attendanceTypeNeedsSupervisorRouteCode(attendanceType) && !supervisorRouteCode) {
    return res.status(400).json({ message: 'SUPERVISOR_ROUTE_CODE_REQUIRED' });
  }

  if (attendanceTypeNeedsSchedule && !selectedScheduleId) {
    return res.status(400).json({ message: 'SCHEDULE_ID_REQUIRED' });
  }

  try {
    const students = await loadStudents();
    const matchedStudent = students.find((student) => normalizeDigits(student?.studentId || '') === studentId);
    if (!matchedStudent) {
      return res.status(404).json({ message: 'STUDENT_NOT_FOUND' });
    }

    const db = ensureFirebaseDb();
    let selectedSchedule = null;

    if (attendanceTypeNeedsSchedule) {
      const scheduleSnap = await getDoc(doc(db, 'busSchedules', selectedScheduleId));
      if (!scheduleSnap.exists()) {
        return res.status(404).json({ message: 'SCHEDULE_NOT_FOUND' });
      }

      const scheduleData = scheduleSnap.data() || {};
      const expectedBookingType = attendanceType === 'early_bus' ? 'early' : 'late';
      const actualBookingType = String(scheduleData.bookingType || '').trim();

      if (actualBookingType !== expectedBookingType) {
        return res.status(400).json({ message: 'SCHEDULE_TYPE_MISMATCH' });
      }

      if (!scheduleAppliesToDate(scheduleData, normalizedServiceDate)) {
        return res.status(400).json({ message: 'SCHEDULE_NOT_APPLICABLE_TO_DATE' });
      }

      selectedSchedule = {
        id: selectedScheduleId,
        busName: String(scheduleData.busName || '').trim(),
        routeCode: normalizeRouteCode(scheduleData.routeCode || ''),
        departureTime: String(scheduleData.departureTime || '').trim()
      };
    }
    const nowIso = new Date().toISOString();
    const recordedAt = normalizeTimestampIso(scannedAtRaw) || nowIso;
    const studentRouteCode = normalizeRouteCode(matchedStudent?.routeCode || '');
    const recordedRouteCode = attendanceTypeNeedsSupervisorRouteCode(attendanceType)
      ? supervisorRouteCode
      : (selectedSchedule?.routeCode || studentRouteCode);
    const savedRecordRef = await addDoc(collection(db, 'supervisorAttendanceLogs'), {
      serviceDate: normalizedServiceDate,
      attendanceType,
      supervisorName,
      supervisorRouteCode,
      recordedRouteCode,
      scheduleId: selectedSchedule?.id || '',
      busName: selectedSchedule?.busName || '',
      departureTime: selectedSchedule?.departureTime || '',
      studentId,
      fullName: String(matchedStudent?.fullName || '').trim(),
      program: String(matchedStudent?.program || '').trim(),
      studentRoute: String(matchedStudent?.route || '').trim(),
      studentRouteCode,
      recordedAt,
      source: 'supervisor_scanner'
    });

    return res.json({
      message: 'SUPERVISOR_ATTENDANCE_RECORDED',
      record: {
        id: savedRecordRef.id,
        serviceDate: normalizedServiceDate,
        attendanceType,
        supervisorName,
        supervisorRouteCode,
        recordedRouteCode,
        scheduleId: selectedSchedule?.id || '',
        busName: selectedSchedule?.busName || '',
        departureTime: selectedSchedule?.departureTime || '',
        studentId,
        fullName: String(matchedStudent?.fullName || '').trim(),
        recordedAt
      }
    });
  } catch (error) {
    console.error('Supervisor attendance mark error:', error);
    const code = String(error?.code || '').trim();
    if (code === 'permission-denied') {
      return res.status(500).json({ message: 'SUPERVISOR_ATTENDANCE_WRITE_DENIED' });
    }

    if (code === 'unavailable') {
      return res.status(503).json({ message: 'FIREBASE_UNAVAILABLE' });
    }

    if (code === 'invalid-argument') {
      return res.status(400).json({ message: 'INVALID_ATTENDANCE_PAYLOAD' });
    }

    return res.status(500).json({ message: `INTERNAL_SERVER_ERROR:${code || 'UNKNOWN'}` });
  }
});

app.post('/api/supervisor/attendance/mark-bulk', requireSupervisorAccess, async (req, res) => {
  const studentIdsRaw = Array.isArray(req.body?.studentIds) ? req.body.studentIds : [];
  const supervisorName = String(req.body?.supervisorName || '').trim();
  const attendanceType = normalizeSupervisorAttendanceType(req.body?.attendanceType);
  const supervisorRouteCode = normalizeRouteCode(req.body?.supervisorRouteCode || '');
  const selectedScheduleId = String(req.body?.selectedScheduleId || '').trim();
  const scannedAtRaw = String(req.body?.scannedAt || '').trim();
  const serviceDate = String(req.body?.serviceDate || '').trim() || getTodayLocalDate();
  const normalizedServiceDate = normalizeServiceDateInput(serviceDate);
  const attendanceTypeNeedsSchedule = attendanceType === 'early_bus' || attendanceType === 'late_bus';

  if (!supervisorName || !attendanceType || studentIdsRaw.length === 0) {
    return res.status(400).json({ message: 'SUPERVISOR_ATTENDANCE_REQUIRED_FIELDS' });
  }

  if (studentIdsRaw.length > 500) {
    return res.status(400).json({ message: 'BULK_LIMIT_EXCEEDED' });
  }

  if (attendanceTypeNeedsSupervisorRouteCode(attendanceType) && !supervisorRouteCode) {
    return res.status(400).json({ message: 'SUPERVISOR_ROUTE_CODE_REQUIRED' });
  }

  if (attendanceTypeNeedsSchedule && !selectedScheduleId) {
    return res.status(400).json({ message: 'SCHEDULE_ID_REQUIRED' });
  }

  try {
    const db = ensureFirebaseDb();
    const students = await loadStudents();
    const studentsById = new Map();

    for (const student of students) {
      const normalizedStudentId = normalizeDigits(student?.studentId || '');
      if (normalizedStudentId) {
        studentsById.set(normalizedStudentId, student);
      }
    }

    let selectedSchedule = null;
    if (attendanceTypeNeedsSchedule) {
      const scheduleSnap = await getDoc(doc(db, 'busSchedules', selectedScheduleId));
      if (!scheduleSnap.exists()) {
        return res.status(404).json({ message: 'SCHEDULE_NOT_FOUND' });
      }

      const scheduleData = scheduleSnap.data() || {};
      const expectedBookingType = attendanceType === 'early_bus' ? 'early' : 'late';
      const actualBookingType = String(scheduleData.bookingType || '').trim();

      if (actualBookingType !== expectedBookingType) {
        return res.status(400).json({ message: 'SCHEDULE_TYPE_MISMATCH' });
      }

      if (!scheduleAppliesToDate(scheduleData, normalizedServiceDate)) {
        return res.status(400).json({ message: 'SCHEDULE_NOT_APPLICABLE_TO_DATE' });
      }

      selectedSchedule = {
        id: selectedScheduleId,
        busName: String(scheduleData.busName || '').trim(),
        routeCode: normalizeRouteCode(scheduleData.routeCode || ''),
        departureTime: String(scheduleData.departureTime || '').trim()
      };
    }

    const uniqueStudentIds = Array.from(new Set(studentIdsRaw.map((value) => normalizeDigits(value || '')).filter(Boolean)));
    const failures = [];
    const recordsToWrite = [];

    for (const studentId of uniqueStudentIds) {
      const matchedStudent = studentsById.get(studentId);
      if (!matchedStudent) {
        failures.push({ studentId, reason: 'STUDENT_NOT_FOUND' });
        continue;
      }

      const nowIso = new Date().toISOString();
      const recordedAt = normalizeTimestampIso(scannedAtRaw) || nowIso;
      const studentRouteCode = normalizeRouteCode(matchedStudent?.routeCode || '');
      const recordedRouteCode = attendanceTypeNeedsSupervisorRouteCode(attendanceType)
        ? supervisorRouteCode
        : (selectedSchedule?.routeCode || studentRouteCode);

      recordsToWrite.push({
        serviceDate: normalizedServiceDate,
        attendanceType,
        supervisorName,
        supervisorRouteCode,
        recordedRouteCode,
        scheduleId: selectedSchedule?.id || '',
        busName: selectedSchedule?.busName || '',
        departureTime: selectedSchedule?.departureTime || '',
        studentId,
        fullName: String(matchedStudent?.fullName || '').trim(),
        program: String(matchedStudent?.program || '').trim(),
        studentRoute: String(matchedStudent?.route || '').trim(),
        studentRouteCode,
        recordedAt,
        source: 'supervisor_scanner'
      });
    }

    if (recordsToWrite.length > 0) {
      const batch = writeBatch(db);

      for (const record of recordsToWrite) {
        const recordRef = doc(collection(db, 'supervisorAttendanceLogs'));
        batch.set(recordRef, record);
      }

      await batch.commit();
    }

    return res.json({
      message: 'SUPERVISOR_BULK_ATTENDANCE_RECORDED',
      totalRequested: studentIdsRaw.length,
      totalUnique: uniqueStudentIds.length,
      totalRecorded: recordsToWrite.length,
      totalFailed: failures.length,
      failures
    });
  } catch (error) {
    console.error('Supervisor bulk attendance mark error:', error);
    const code = String(error?.code || '').trim();
    if (code === 'permission-denied') {
      return res.status(500).json({ message: 'SUPERVISOR_ATTENDANCE_WRITE_DENIED' });
    }

    if (code === 'unavailable') {
      return res.status(503).json({ message: 'FIREBASE_UNAVAILABLE' });
    }

    return res.status(500).json({ message: `INTERNAL_SERVER_ERROR:${code || 'UNKNOWN'}` });
  }
});

app.post('/api/student/login', studentLoginLimiter, async (req, res) => {
  const studentId = normalizeDigits(req.body?.studentId || '');
  const phoneNumber = normalizeDigits(req.body?.phoneNumber || '');

  if (!studentId || !phoneNumber) {
    return res.status(400).json({ message: 'STUDENT_ID_AND_PHONE_REQUIRED' });
  }

  if (!phoneNumber.startsWith('01') || phoneNumber.length !== 11) {
    return res.status(400).json({ message: 'INVALID_PHONE_FORMAT' });
  }

  try {
    const students = await loadStudents();
    const matched = students.find((student) => {
      const candidateId = normalizeDigits(student.studentId || '');
      const candidatePhone = normalizeDigits(student.phoneNumber || '');
      return candidateId === studentId && candidatePhone === phoneNumber;
    });

    if (!matched) {
      return res.status(401).json({ message: 'INVALID_CREDENTIALS' });
    }

    return res.json({
      student: toSafeStudentProfile(matched)
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'INTERNAL_SERVER_ERROR' });
  }
});

app.listen(PORT, HOST, () => {
  console.log(`Auth API listening on http://${HOST}:${PORT}`);
  console.log(`Using students source: ${STUDENTS_JSON_PATH}`);
  console.log(`Using routes source: ${ROUTES_JSON_PATH}`);
  console.log(`Using programs source: ${PROGRAMS_JSON_PATH}`);
  if (ADMIN_JWT_SECRET === 'CHANGE_THIS_SECRET_IN_PRODUCTION') {
    console.warn('Warning: ADMIN_JWT_SECRET is using default insecure value. Set a strong secret in production.');
  }
  if (EXTERNAL_REPORT_PASSWORD === 'change_me') {
    console.warn('Warning: EXTERNAL_REPORT_PASSWORD is using default insecure value. Set a strong password in production.');
  }
});
