import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchSupervisorSnapshot, markSupervisorAttendance, markSupervisorAttendanceBulk } from '../services/supervisorService';
import { buildApiUrl } from '../services/apiConfig';
import { SNAPSHOT_SYNC_EVENT, SNAPSHOT_SYNC_STORAGE_KEY } from '../services/snapshotSyncService';
import { startScanner } from '../services/scannerService';

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return date.toLocaleString('ar-EG');
}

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

function normalizeScannedCode(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }

  const compact = raw.replace(/\s+/g, '');
  if (/^\d{5,}$/.test(compact)) {
    return compact;
  }

  const asciiDigits = normalizeToAsciiDigits(raw);
  const digitRuns = asciiDigits.match(/\d{5,}/g) || [];
  if (digitRuns.length > 0) {
    return digitRuns.sort((left, right) => right.length - left.length)[0];
  }

  return compact;
}

function bookingTypeLabel(type) {
  if (type === 'early') {
    return 'بدري';
  }

  if (type === 'late') {
    return 'متأخر';
  }

  return type || '-';
}

function normalizeImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }

  try {
    return encodeURI(raw);
  } catch (_error) {
    return raw;
  }
}

function getSupervisorImageUrl(studentId) {
  const normalizedId = String(studentId || '').trim();
  if (!normalizedId) {
    return '';
  }

  const accessKey = String(import.meta.env.VITE_SUPERVISOR_ACCESS_KEY || '').trim();
  const query = accessKey ? `?supervisorKey=${encodeURIComponent(accessKey)}` : '';
  return buildApiUrl(`/api/supervisor/student-card/${encodeURIComponent(normalizedId)}${query}`);
}

const SUPERVISOR_MAIN_SITE_URL = 'https://o-bus.vercel.app/supervisors';
const SUPERVISOR_SESSION_STORAGE_KEY = 'obus.supervisor.session.v1';

const SUPERVISOR_ATTENDANCE_OPTIONS = [
  { value: 'going', label: 'ذهاب' },
  { value: 'return', label: 'عودة' },
  { value: 'early_bus', label: 'باص بدري' },
  { value: 'late_bus', label: 'باص متأخر' }
];

const SUPERVISOR_ROUTE_OPTIONS = Array.from({ length: 28 }, (_, index) => `B${index + 1}`);
const BULK_SCAN_MAX = 500;
const DIRECT_SCAN_REPEAT_WINDOW_MS = 8000;

function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function attendanceTypeLabel(type) {
  const match = SUPERVISOR_ATTENDANCE_OPTIONS.find((item) => item.value === type);
  return match ? match.label : (type || '-');
}

function mapSupervisorAttendanceError(errorCode) {
  if (errorCode === 'SUPERVISOR_ROUTE_CODE_REQUIRED') {
    return 'كود الخط مطلوب لتسجيل الذهاب والعودة.';
  }

  if (errorCode === 'SUPERVISOR_AUTH_REQUIRED') {
    return 'صلاحية المشرف غير صحيحة. تأكد من إعداد مفتاح المشرف في البيئة.';
  }

  if (errorCode === 'STUDENT_NOT_FOUND') {
    return 'لا يمكن تسجيل الحضور: الطالب غير موجود بقاعدة البيانات.';
  }

  if (errorCode === 'SUPERVISOR_ATTENDANCE_REQUIRED_FIELDS') {
    return 'بيانات التسجيل غير مكتملة. تأكد من اسم المشرف ونوع التسجيل.';
  }

  if (errorCode === 'SCHEDULE_ID_REQUIRED') {
    return 'اختيار الباص مطلوب لتسجيل بدري/متأخر.';
  }

  if (errorCode === 'SCHEDULE_NOT_FOUND') {
    return 'الباص المختار غير موجود الآن. حدّث البيانات واختر باصًا آخر.';
  }

  if (errorCode === 'SCHEDULE_TYPE_MISMATCH') {
    return 'نوع الباص لا يطابق نوع التسجيل المختار.';
  }

  if (errorCode === 'SCHEDULE_NOT_APPLICABLE_TO_DATE') {
    return 'الباص المختار غير متاح لتاريخ اليوم.';
  }

  if (errorCode === 'SCHEDULE_INACTIVE') {
    return 'الباص المختار غير مفعل حاليًا في النظام.';
  }

  if (errorCode === 'SUPERVISOR_ATTENDANCE_WRITE_DENIED') {
    return 'السيرفر رفض حفظ التسجيل (صلاحيات قاعدة البيانات). تواصل مع الدعم لتعديل صلاحيات Firestore.';
  }

  if (errorCode === 'FIREBASE_UNAVAILABLE') {
    return 'خدمة قاعدة البيانات غير متاحة الآن. حاول مرة أخرى بعد لحظات.';
  }

  if (errorCode === 'INVALID_ATTENDANCE_PAYLOAD') {
    return 'بيانات التسجيل المرسلة غير صالحة. حدّث الصفحة ثم حاول مرة أخرى.';
  }

  return '';
}

function SupervisorScannerPage() {
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState('');
  const [snapshot, setSnapshot] = useState(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState('single');
  const [scannerIntent, setScannerIntent] = useState('lookup');
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [cardImageFailed, setCardImageFailed] = useState(false);
  const [scannerHint, setScannerHint] = useState('');
  const [cardImageSrc, setCardImageSrc] = useState('');
  const [cardImageTryProxy, setCardImageTryProxy] = useState(false);
  const [notFoundCaptureDataUrl, setNotFoundCaptureDataUrl] = useState('');
  const [notFoundCaptureAt, setNotFoundCaptureAt] = useState(0);
  const [supervisorName, setSupervisorName] = useState('');
  const [supervisorRouteCode, setSupervisorRouteCode] = useState('');
  const [attendanceType, setAttendanceType] = useState('');
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
  const [markingAttendance, setMarkingAttendance] = useState(false);
  const [bulkMarkingAttendance, setBulkMarkingAttendance] = useState(false);
  const [markMessage, setMarkMessage] = useState('');
  const [markError, setMarkError] = useState('');
  const [supervisorSetupModalOpen, setSupervisorSetupModalOpen] = useState(true);
  const [bulkScannedIds, setBulkScannedIds] = useState([]);

  const videoRef = useRef(null);
  const scannerControllerRef = useRef(null);
  const autoMarkInFlightRef = useRef(false);
  const recentDirectMarkRef = useRef(new Map());
  const lastScanAtRef = useRef(0);

  const studentsById = useMemo(() => {
    const rows = Array.isArray(snapshot?.students) ? snapshot.students : [];
    const map = new Map();

    for (const student of rows) {
      const key = String(student?.studentId || '').trim();
      if (!key) {
        continue;
      }

      map.set(key, student);
    }

    return map;
  }, [snapshot]);

  const activityByStudentId = useMemo(() => {
    return snapshot?.activityByStudentId && typeof snapshot.activityByStudentId === 'object'
      ? snapshot.activityByStudentId
      : {};
  }, [snapshot]);

  const selectedStudent = studentsById.get(scannedCode) || null;
  const selectedActivity = selectedStudent ? (activityByStudentId[String(selectedStudent.studentId || '').trim()] || null) : null;
  const attendanceSelections = Array.isArray(selectedActivity?.attendance?.selections)
    ? selectedActivity.attendance.selections
    : [];
  const bookings = Array.isArray(selectedActivity?.bookings) ? selectedActivity.bookings : [];
  const selectedStudentCardUrl = String(
    selectedStudent?.studentCardUrl
    || selectedStudent?.studentCardURL
    || selectedStudent?.cardUrl
    || ''
  ).trim();
  const selectedStudentCardDirectImage = normalizeImageUrl(selectedStudentCardUrl);
  const selectedStudentCardProxyImage = selectedStudent
    ? getSupervisorImageUrl(selectedStudent.studentId)
    : '';
  const attendanceTypeRequiresRouteCode = attendanceType === 'going' || attendanceType === 'return';
  const attendanceTypeNeedsSchedule = attendanceType === 'early_bus' || attendanceType === 'late_bus';
  const bookingSchedules = useMemo(() => {
    const earlyRows = Array.isArray(snapshot?.adminDashboard?.earlySchedules)
      ? snapshot.adminDashboard.earlySchedules
      : [];
    const lateRows = Array.isArray(snapshot?.adminDashboard?.lateSchedules)
      ? snapshot.adminDashboard.lateSchedules
      : [];

    return [...earlyRows, ...lateRows];
  }, [snapshot]);
  const attendanceScheduleOptions = useMemo(() => {
    if (!attendanceTypeNeedsSchedule) {
      return [];
    }

    const bookingType = attendanceType === 'early_bus' ? 'early' : 'late';
    return bookingSchedules
      .filter((item) => String(item?.bookingType || '').trim() === bookingType)
      .map((item) => ({
        id: String(item?.id || '').trim(),
        label: `${String(item?.busName || 'باص بدون اسم').trim()} - ${String(item?.routeCode || item?.routeName || '-').trim()} - ${String(item?.departureTime || '--:--').trim()}${item?.isActive === false ? ' (غير مفعل)' : ''}`
      }))
      .filter((item) => item.id);
  }, [attendanceTypeNeedsSchedule, attendanceType, bookingSchedules]);
  const selectedScheduleOption = useMemo(
    () => attendanceScheduleOptions.find((item) => item.id === selectedScheduleId) || null,
    [attendanceScheduleOptions, selectedScheduleId]
  );
  const supervisorAttendanceRecords = useMemo(() => {
    const rows = snapshot?.adminDashboard?.supervisorAttendance?.records;
    return Array.isArray(rows) ? rows : [];
  }, [snapshot]);
  const selectedStudentSupervisorRecordsToday = useMemo(() => {
    if (!selectedStudent) {
      return [];
    }

    const today = getTodayLocalDate();
    const selectedStudentId = String(selectedStudent.studentId || '').trim();
    return supervisorAttendanceRecords
      .filter((record) => String(record?.studentId || '').trim() === selectedStudentId)
      .filter((record) => String(record?.serviceDate || '').trim() === today);
  }, [selectedStudent, supervisorAttendanceRecords]);
  const selectedStudentAttendanceCounts = useMemo(() => {
    const base = {
      going: 0,
      return: 0,
      early_bus: 0,
      late_bus: 0
    };

    for (const record of selectedStudentSupervisorRecordsToday) {
      const key = String(record?.attendanceType || '').trim();
      if (Object.prototype.hasOwnProperty.call(base, key)) {
        base[key] += 1;
      }
    }

    return base;
  }, [selectedStudentSupervisorRecordsToday]);
  const isDirectScanModeActive = scannerModalOpen && scannerIntent === 'direct';

  async function loadSnapshot() {
    try {
      setSnapshotLoading(true);
      setSnapshotError('');
      const payload = await fetchSupervisorSnapshot();
      setSnapshot(payload);
    } catch (_error) {
      setSnapshotError('تعذر تحميل بيانات المشرفين من الخادم.');
    } finally {
      setSnapshotLoading(false);
    }
  }

  function stopCamera() {
    if (scannerControllerRef.current && typeof scannerControllerRef.current.stop === 'function') {
      scannerControllerRef.current.stop();
      scannerControllerRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraActive(false);
  }

  function getSupervisorSetupValidationError() {
    const normalizedSupervisorName = String(supervisorName || '').trim();
    if (!normalizedSupervisorName) {
      return 'اكتب اسم المشرف أولًا.';
    }

    if (!attendanceType) {
      return 'اختر نوع التسجيل أولًا.';
    }

    if (attendanceTypeRequiresRouteCode && !supervisorRouteCode) {
      return 'اختر كود الخط (B1-B28) قبل بدء التسجيل.';
    }

    if (attendanceTypeNeedsSchedule && !selectedScheduleId) {
      return 'اختر باص من القائمة قبل بدء التسجيل.';
    }

    return '';
  }

  function openLookupScannerModal() {
    setScannerMode('single');
    setScannerIntent('lookup');
    setScannerModalOpen(true);
    setCameraError('');
  }

  function openDirectAttendanceScannerModal() {
    const setupError = getSupervisorSetupValidationError();
    if (setupError) {
      setScannerIntent('lookup');
      setMarkError(setupError);
      setSupervisorSetupModalOpen(true);
      return;
    }

    setScannerMode('single');
    setScannerIntent('direct');
    setScannerModalOpen(true);
    setCameraError('');
    setScannerHint('وضع التسجيل المباشر مفعل. سيتم حفظ الحضور فور قراءة الباركود.');
  }

  function openBulkScannerModal() {
    setScannerMode('bulk');
    setScannerIntent('bulk');
    setBulkScannedIds([]);
    setScannerHint('ابدأ مسح الباركودات. كل طالب سيضاف مرة واحدة فقط.');
    setScannerModalOpen(true);
    setCameraError('');
  }

  function closeScannerModal() {
    setScannerModalOpen(false);
    setScannerIntent('lookup');
    setScannerHint('');
    stopCamera();
  }

  function openImagePreview() {
    if (!cardImageSrc || cardImageFailed) {
      return;
    }

    setImagePreviewOpen(true);
  }

  function closeImagePreview() {
    setImagePreviewOpen(false);
  }

  function applyScannedCode(rawValue) {
    const value = normalizeScannedCode(rawValue);
    if (!value) {
      return;
    }

    const now = Date.now();
    if (now - lastScanAtRef.current < 1200) {
      return;
    }

    lastScanAtRef.current = now;

    if (scannerMode === 'bulk') {
      setBulkScannedIds((previous) => {
        if (previous.includes(value)) {
          return previous;
        }

        if (previous.length >= BULK_SCAN_MAX) {
          return previous;
        }

        return [...previous, value];
      });
      setScannerHint(`تمت إضافة ID: ${value}`);
      return;
    }

    if (isDirectScanModeActive && autoMarkInFlightRef.current) {
      return;
    }

    setScannedCode(value);
    setManualCode(value);

    // Keep a visual evidence frame in case scanned ID is not found.
    if (videoRef.current && videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const context = canvas.getContext('2d');
        if (context) {
          context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          setNotFoundCaptureDataUrl(canvas.toDataURL('image/jpeg', 0.92));
          setNotFoundCaptureAt(now);
        }
      } catch (_captureError) {
        // Ignore capture errors and continue normal scan flow.
      }
    }

    if (isDirectScanModeActive) {
      autoMarkInFlightRef.current = true;
      void submitAttendanceForStudentId(value, { fromDirectScan: true }).finally(() => {
        autoMarkInFlightRef.current = false;
      });
      return;
    }

    if (scannerModalOpen) {
      closeScannerModal();
    }
  }

  function handleRemoveBulkId(studentId) {
    setBulkScannedIds((previous) => previous.filter((item) => item !== studentId));
  }

  function handleClearBulkIds() {
    setBulkScannedIds([]);
    setScannerHint('تم مسح قائمة التسجيل الجماعي.');
  }

  function handleReturnToMainSite() {
    window.location.assign(SUPERVISOR_MAIN_SITE_URL);
  }

  async function handleCopyScannedId() {
    if (!scannedCode) {
      return;
    }

    try {
      await navigator.clipboard.writeText(scannedCode);
      setScannerHint('تم نسخ ID المقروء للحافظة.');
    } catch (_error) {
      setScannerHint('تعذر نسخ ID تلقائيًا. انسخه يدويًا من الحقل.');
    }
  }

  function handleDownloadNotFoundCapture() {
    if (!notFoundCaptureDataUrl) {
      return;
    }

    const stamp = notFoundCaptureAt ? new Date(notFoundCaptureAt).toISOString().replace(/[:.]/g, '-') : Date.now();
    const safeId = String(scannedCode || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
    const link = document.createElement('a');
    link.href = notFoundCaptureDataUrl;
    link.download = `supervisor-scan-${safeId}-${stamp}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handleClearManualCode() {
    setManualCode('');
    setScannedCode('');
    setMarkError('');
    setMarkMessage('');
  }

  function handleSaveSupervisorSetup() {
    const setupError = getSupervisorSetupValidationError();
    if (setupError) {
      setMarkError(setupError);
      return;
    }

    setMarkError('');
    setSupervisorSetupModalOpen(false);
  }

  async function submitAttendanceForStudentId(studentId, { fromDirectScan = false } = {}) {
    const normalizedSupervisorName = String(supervisorName || '').trim();
    const normalizedStudentId = String(studentId || '').trim();

    const setupError = getSupervisorSetupValidationError();
    if (setupError) {
      setMarkError(setupError);
      return null;
    }

    if (!normalizedStudentId) {
      setMarkError('امسح باركود طالب صحيح أولًا ثم سجّل الحضور.');
      return null;
    }

    const matchedStudent = studentsById.get(normalizedStudentId) || null;
    if (!matchedStudent) {
      setMarkError('لا يمكن تسجيل الحضور: الطالب غير موجود بقاعدة البيانات.');
      return null;
    }

    if (fromDirectScan) {
      const now = Date.now();
      const dedupeKey = [
        getTodayLocalDate(),
        attendanceType,
        attendanceTypeRequiresRouteCode ? supervisorRouteCode : '',
        attendanceTypeNeedsSchedule ? selectedScheduleId : '',
        normalizedStudentId
      ].join('::');

      for (const [key, expiresAt] of recentDirectMarkRef.current.entries()) {
        if (expiresAt <= now) {
          recentDirectMarkRef.current.delete(key);
        }
      }

      const existingExpiry = Number(recentDirectMarkRef.current.get(dedupeKey) || 0);
      if (existingExpiry > now) {
        setScannerHint(`تم تسجيل ID: ${normalizedStudentId} قبل لحظات، سيتم تجاهل التكرار.`);
        return null;
      }

      recentDirectMarkRef.current.set(dedupeKey, now + DIRECT_SCAN_REPEAT_WINDOW_MS);
    }

    try {
      setMarkingAttendance(true);
      const response = await markSupervisorAttendance({
        studentId: normalizedStudentId,
        supervisorName: normalizedSupervisorName,
        attendanceType,
        supervisorRouteCode: attendanceTypeRequiresRouteCode ? supervisorRouteCode : '',
        selectedScheduleId: attendanceTypeNeedsSchedule ? selectedScheduleId : '',
        serviceDate: getTodayLocalDate(),
        scannedAt: new Date().toISOString()
      });

      setMarkMessage(
        `✅ تم تسجيل ${attendanceTypeLabel(attendanceType)} للطالب ${matchedStudent.fullName || '-'} بواسطة ${normalizedSupervisorName}${selectedScheduleOption ? ` على ${selectedScheduleOption.label}` : ''} الساعة ${formatDateTime(response?.record?.recordedAt || new Date().toISOString())}.`
      );
      await loadSnapshot();

      if (fromDirectScan) {
        setScannerHint(`تم حفظ حضور الطالب ${matchedStudent.fullName || normalizedStudentId} تلقائيًا.`);
      }

      return response;
    } catch (error) {
      const errorCode = error instanceof Error ? String(error.code || error.message || '') : '';
      const mappedMessage = mapSupervisorAttendanceError(errorCode);
      setMarkError(mappedMessage || `تعذر حفظ تسجيل الحضور الآن. (${errorCode || 'UNKNOWN_ERROR'})`);
      return null;
    } finally {
      setMarkingAttendance(false);
    }
  }

  async function handleMarkAttendance() {
    setMarkError('');
    setMarkMessage('');
    const selectedStudentId = String(selectedStudent?.studentId || '').trim();
    await submitAttendanceForStudentId(selectedStudentId);
  }

  async function handleConfirmBulkAttendance() {
    setMarkError('');
    setMarkMessage('');

    const normalizedSupervisorName = String(supervisorName || '').trim();
    if (!normalizedSupervisorName) {
      setMarkError('اكتب اسم المشرف أولًا قبل التسجيل الجماعي.');
      return;
    }

    if (!attendanceType) {
      setMarkError('اختر نوع التسجيل أولًا قبل التسجيل الجماعي.');
      return;
    }

    if (attendanceTypeRequiresRouteCode && !supervisorRouteCode) {
      setMarkError('اختر كود الخط (B1 - B28) لحالتي الذهاب أو العودة.');
      return;
    }

    if (attendanceTypeNeedsSchedule && !selectedScheduleId) {
      setMarkError('اختر باصًا من القائمة لحالتي بدري أو متأخر.');
      return;
    }

    if (bulkScannedIds.length === 0) {
      setMarkError('امسح باركودات الطلاب أولًا قبل التأكيد.');
      return;
    }

    try {
      setBulkMarkingAttendance(true);
      const response = await markSupervisorAttendanceBulk({
        studentIds: bulkScannedIds,
        supervisorName: normalizedSupervisorName,
        attendanceType,
        supervisorRouteCode: attendanceTypeRequiresRouteCode ? supervisorRouteCode : '',
        selectedScheduleId: attendanceTypeNeedsSchedule ? selectedScheduleId : '',
        serviceDate: getTodayLocalDate(),
        scannedAt: new Date().toISOString()
      });

      const failedRows = Array.isArray(response?.failures) ? response.failures : [];
      const failedPreview = failedRows
        .slice(0, 3)
        .map((item) => `${item.studentId} (${item.reason})`)
        .join(' - ');

      setMarkMessage(
        `✅ تم التسجيل الجماعي بنجاح. تم حفظ ${Number(response?.totalRecorded || 0)} طالب${Number(response?.totalFailed || 0) > 0 ? `، وفشل ${Number(response?.totalFailed || 0)}: ${failedPreview}${failedRows.length > 3 ? ' ...' : ''}` : ''}.`
      );

      setScannerModalOpen(false);
      setBulkScannedIds([]);
      await loadSnapshot();
    } catch (error) {
      const errorCode = error instanceof Error ? String(error.code || error.message || '') : '';
      if (errorCode === 'BULK_LIMIT_EXCEEDED') {
        setMarkError(`حد التسجيل الجماعي هو ${BULK_SCAN_MAX} طالب في العملية الواحدة.`);
      } else {
        const mappedMessage = mapSupervisorAttendanceError(errorCode);
        setMarkError(mappedMessage || `تعذر حفظ التسجيل الجماعي الآن. (${errorCode || 'UNKNOWN_ERROR'})`);
      }
    } finally {
      setBulkMarkingAttendance(false);
    }
  }

  async function startCamera() {
    setCameraError('');
    setScannerHint('');

    if (!('mediaDevices' in navigator) || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('الكاميرا غير مدعومة في هذا المتصفح. استخدم الإدخال اليدوي.');
      return;
    }

    if (!videoRef.current) {
      setCameraError('تعذر تجهيز الفيديو للكاميرا.');
      return;
    }

    try {
      scannerControllerRef.current = await startScanner({
        videoElement: videoRef.current,
        onCodeDetected: applyScannedCode,
        onStatus: (message) => {
          setScannerHint(String(message || '').trim());
        },
        onError: () => {}
      });
      setCameraActive(true);
    } catch (_error) {
      setCameraError('تعذر تشغيل ماسح الكاميرا. جرّب الإدخال اليدوي أو المسح من صورة باركود.');
      stopCamera();
    }
  }

  function handleManualSubmit(event) {
    event.preventDefault();
    applyScannedCode(manualCode);
  }

  function handleScannerModalOverlayClick(event) {
    if (event.target === event.currentTarget) {
      closeScannerModal();
    }
  }

  function handleImageModalOverlayClick(event) {
    if (event.target === event.currentTarget) {
      closeImagePreview();
    }
  }

  useEffect(() => {
    void loadSnapshot();

    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SUPERVISOR_SESSION_STORAGE_KEY);
      if (!raw) {
        return;
      }

      const payload = JSON.parse(raw);
      const storedName = String(payload?.supervisorName || '').trim();
      const storedRouteCode = String(payload?.supervisorRouteCode || '').trim().toUpperCase();

      if (storedName) {
        setSupervisorName(storedName);
      }

      if (SUPERVISOR_ROUTE_OPTIONS.includes(storedRouteCode)) {
        setSupervisorRouteCode(storedRouteCode);
      }
    } catch (_error) {
      // Ignore malformed local session payload.
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SUPERVISOR_SESSION_STORAGE_KEY, JSON.stringify({
        supervisorName: String(supervisorName || '').trim(),
        supervisorRouteCode: String(supervisorRouteCode || '').trim().toUpperCase()
      }));
    } catch (_error) {
      // Ignore local storage write failures.
    }
  }, [supervisorName, supervisorRouteCode]);

  useEffect(() => {
    setSelectedScheduleId('');
    setScannerIntent('lookup');
  }, [attendanceType]);

  useEffect(() => {
    let isRefreshing = false;

    const refreshFromSync = () => {
      if (isRefreshing) {
        return;
      }

      isRefreshing = true;
      void loadSnapshot().finally(() => {
        isRefreshing = false;
      });
    };

    const onSnapshotEvent = () => {
      refreshFromSync();
    };

    const onStorageEvent = (event) => {
      if (event.key !== SNAPSHOT_SYNC_STORAGE_KEY) {
        return;
      }

      refreshFromSync();
    };

    window.addEventListener(SNAPSHOT_SYNC_EVENT, onSnapshotEvent);
    window.addEventListener('storage', onStorageEvent);

    return () => {
      window.removeEventListener(SNAPSHOT_SYNC_EVENT, onSnapshotEvent);
      window.removeEventListener('storage', onStorageEvent);
    };
  }, []);

  useEffect(() => {
    if (!scannerModalOpen) {
      return;
    }

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [scannerModalOpen]);

  useEffect(() => {
    setCardImageFailed(false);
  }, [selectedStudent?.studentId, scannedCode]);

  useEffect(() => {
    if (!selectedStudent) {
      setCardImageSrc('');
      setCardImageTryProxy(false);
      return;
    }

    if (selectedStudentCardDirectImage) {
      setCardImageSrc(selectedStudentCardDirectImage);
      setCardImageTryProxy(false);
      return;
    }

    if (selectedStudentCardProxyImage) {
      setCardImageSrc(selectedStudentCardProxyImage);
      setCardImageTryProxy(true);
      return;
    }

    setCardImageSrc('');
    setCardImageTryProxy(false);
  }, [selectedStudent?.studentId, selectedStudentCardDirectImage, selectedStudentCardProxyImage]);

  function handleCardImageError() {
    if (!cardImageTryProxy && selectedStudentCardProxyImage && selectedStudentCardProxyImage !== cardImageSrc) {
      setCardImageTryProxy(true);
      setCardImageSrc(selectedStudentCardProxyImage);
      return;
    }

    setCardImageFailed(true);
  }

  return (
    <main className="app-shell supervisor-shell" aria-label="بوابة المشرفين">
      <section className="supervisor-hero">
        <div className="supervisor-hero-top">
          <div className="supervisor-brand">
            <img src="/assets/Img/red-logo.png" alt="AIU Bus" className="supervisor-logo" />
            <div>
              <p>بوابة المشرفين</p>
              <h1>عرض سجل الحضور و الحجز</h1>
            </div>
          </div>
          <button className="btn supervisor-back-btn" type="button" onClick={handleReturnToMainSite}>العودة للموقع</button>
        </div>

        <div className="supervisor-session-pill-row" aria-label="ملخص جلسة المشرف">
          <span className="supervisor-session-pill">المشرف: {String(supervisorName || '-').trim() || '-'}</span>
          <span className="supervisor-session-pill">الحالة: {attendanceTypeLabel(attendanceType)}</span>
          <span className="supervisor-session-pill">اليوم: {getTodayLocalDate()}</span>
          {attendanceTypeRequiresRouteCode ? <span className="supervisor-session-pill">الخط: {supervisorRouteCode || '-'}</span> : null}
          {attendanceTypeNeedsSchedule ? <span className="supervisor-session-pill">الباص: {selectedScheduleOption?.label || '-'}</span> : null}
          <button className="btn btn-secondary supervisor-session-edit-btn" type="button" onClick={() => setSupervisorSetupModalOpen(true)}>
            تعديل بيانات المشرف
          </button>
        </div>

        <form className="scanner-search-bar" onSubmit={handleManualSubmit}>
          <div className="scanner-search-input-wrap">
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input
              id="manual-student-id"
              className="field-input scanner-search-input"
              type="text"
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="اكتب ID الطالب ثم اضغط بحث"
            />
            <button
              className="scanner-clear-btn"
              type="button"
              onClick={handleClearManualCode}
              aria-label="مسح حقل ID"
              title="مسح"
              disabled={!manualCode}
            >
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </div>
          <div className="scanner-search-controls">
            <button className="btn scanner-submit-btn" type="submit">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" /> بحث بالرقم
            </button>
          </div>
        </form>

        <div className="supervisor-quick-actions" aria-label="أدوات سريعة للمشرف">
          <button className="btn btn-secondary" type="button" onClick={openLookupScannerModal}>
            <i className="fa-solid fa-camera" aria-hidden="true" /> فتح كاميرا البحث
          </button>
          <button className="btn btn-primary" type="button" onClick={openDirectAttendanceScannerModal}>
            <i className="fa-solid fa-camera" aria-hidden="true" /> فتح كاميرا التسجيل الفوري
          </button>
          <button className="btn btn-secondary" type="button" onClick={openBulkScannerModal}>
            <i className="fa-solid fa-camera" aria-hidden="true" /> فتح كاميرا التسجيل الجماعي
          </button>
          <span className={`supervisor-quick-status ${isDirectScanModeActive ? 'active' : ''}`}>
            {isDirectScanModeActive ? 'التسجيل المباشر مفعل' : 'وضع البحث العادي'}
          </span>
        </div>
      </section>

      <section className="supervisor-grid supervisor-grid-single">
        <article className="supervisor-panel result-panel">
          <header>
            <h2>بيانات الطالب</h2>
            <p>نتيجة الاسكان الحالية.</p>
          </header>

          {cameraError ? <p className="form-error">{cameraError}</p> : null}
          {snapshotError ? <p className="form-error">{snapshotError}</p> : null}
          {markError ? <p className="form-error">{markError}</p> : null}
          {markMessage ? <p className="success-text">{markMessage}</p> : null}
          {snapshot?.generatedAt ? <p className="hint-text">آخر مزامنة: {formatDateTime(snapshot.generatedAt)}</p> : null}

          {!scannedCode ? (
            <p className="hint-text">ابدأ الاسكان أو اكتب ID الطالب يدويًا.</p>
          ) : null}

          {scannedCode && !selectedStudent ? (
            <div className="supervisor-empty-state supervisor-empty-state-warning" role="alert" aria-live="assertive">
              <div className="supervisor-empty-state-head">
                <span className="supervisor-empty-state-icon" aria-hidden="true"><i className="fa-solid fa-triangle-exclamation" /></span>
                <h3>تعذّر العثور على الطالب</h3>
              </div>
              <p className="supervisor-empty-state-subtitle">الـ ID المقروء غير مسجل في قاعدة الطلاب الحالية.</p>
              <p className="supervisor-empty-state-code">ID: {scannedCode}</p>
              <p className="supervisor-empty-state-hint">يمكنك نسخ الـ ID وحفظ لقطة المسح لإرسالها للمسؤول.</p>
              <div className="supervisor-not-found-actions">
                <button className="btn btn-secondary" type="button" onClick={handleCopyScannedId}>نسخ الـ ID</button>
                <button className="btn btn-primary" type="button" onClick={handleDownloadNotFoundCapture} disabled={!notFoundCaptureDataUrl}>حفظ صورة الاسكان</button>
              </div>
              {notFoundCaptureDataUrl ? (
                <div className="supervisor-not-found-capture-wrap">
                  <img src={notFoundCaptureDataUrl} alt="لقطة وقت الاسكان" className="supervisor-not-found-capture" loading="lazy" />
                </div>
              ) : null}
            </div>
          ) : null}

          {selectedStudent ? (
            <div className="supervisor-result-content">
              <section className="student-id-card-preview" aria-label="بطاقة هوية الطالب">
                <div className="id-card-head">
                  <img src="/assets/Img/aiu-logo.png" alt="AIU" />
                  <span>AIU Student ID</span>
                </div>
                <div className="id-card-main">
                  <div className="id-student-photo-wrap">
                    {cardImageSrc && !cardImageFailed ? (
                      <img
                        className="id-student-photo"
                        src={cardImageSrc}
                        alt={`بطاقة ${selectedStudent.fullName || 'طالب'}`}
                        loading="lazy"
                        role="button"
                        tabIndex={0}
                        aria-label="فتح صورة بطاقة الطالب"
                        title="اضغط لعرض الصورة"
                        onClick={openImagePreview}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openImagePreview();
                          }
                        }}
                        onError={handleCardImageError}
                      />
                    ) : (
                      <div className="id-avatar">{String(selectedStudent.fullName || '?').slice(0, 1)}</div>
                    )}
                  </div>
                  <div>
                    <h3>{selectedStudent.fullName || '-'}</h3>
                    <p>ID: {selectedStudent.studentId || '-'}</p>
                    <p>{selectedStudent.program || '-'}</p>
                  </div>
                </div>
              </section>

              <section className="supervisor-info-block">
                <h4>البيانات الأساسية</h4>
                <p>الموبايل: {selectedStudent.phoneNumber || '-'}</p>
                <p>الخط: {selectedStudent.route || '-'} ({selectedStudent.routeCode || '-'})</p>
                <p>الاشتراك: {selectedStudent.subscriptionType || '-'}</p>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => void handleMarkAttendance()}
                  disabled={markingAttendance}
                >
                  {markingAttendance ? 'جارٍ تسجيل الحضور...' : `تأكيد ${attendanceTypeLabel(attendanceType)}`}
                </button>
              </section>

              <section className="supervisor-info-block">
                <h4>حالة تسجيل اليوم</h4>
                {selectedStudentSupervisorRecordsToday.length === 0 ? (
                  <p className="hint-text">لم يتم تسجيل حضور لهذا الطالب اليوم بأي حالة.</p>
                ) : (
                  <>
                    <div className="attendance-chip-list">
                      {SUPERVISOR_ATTENDANCE_OPTIONS.map((option) => (
                        <span key={`student-type-${option.value}`} className="attendance-chip">
                          {option.label}: {selectedStudentAttendanceCounts[option.value] || 0}
                        </span>
                      ))}
                    </div>
                    <p className="hint-text">آخر تسجيل: {attendanceTypeLabel(selectedStudentSupervisorRecordsToday[0]?.attendanceType)} - {formatDateTime(selectedStudentSupervisorRecordsToday[0]?.recordedAt)}</p>
                  </>
                )}
              </section>

              <section className="supervisor-info-block">
                <h4>الحضور</h4>
                {attendanceSelections.length === 0 ? <p className="hint-text">لا توجد بيانات حضور محفوظة لهذا الطالب.</p> : null}
                {attendanceSelections.length > 0 ? (
                  <div className="attendance-chip-list">
                    {attendanceSelections.map((item, index) => (
                      <span key={`${item.dayName}-${index}`} className="attendance-chip">
                        {item.dayName} - {item.route || '-'}
                      </span>
                    ))}
                  </div>
                ) : null}
              </section>

              <section className="supervisor-info-block">
                <h4>الحجوزات</h4>
                {bookings.length === 0 ? <p className="hint-text">لا توجد حجوزات مسجلة حاليًا.</p> : null}
                {bookings.length > 0 ? (
                  <div className="booking-log-list">
                    {bookings.slice(0, 6).map((booking, index) => (
                      <article key={`${booking.scheduleId}-${booking.serviceDate}-${index}`} className="booking-log-item">
                        <strong>{booking.busName || 'باص بدون اسم'}</strong>
                        <p>النوع: {bookingTypeLabel(booking.bookingType)} | التاريخ: {booking.serviceDate || '-'}</p>
                        <p>الخط: {booking.routeName || '-'} | التحرك: {booking.departureTime || '-'}</p>
                      </article>
                    ))}
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}
        </article>
      </section>

      {supervisorSetupModalOpen ? (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="إعداد بيانات المشرف">
          <div className="admin-modal supervisor-setup-modal">
            <div className="admin-modal-head">
              <h3>ابدأ بإعداد جلسة المشرف</h3>
            </div>

            <p className="hint-text">اكتب اسم المشرف، وحدد نوع التسجيل الحالي قبل بدء الاسكان.</p>
            {markError ? <p className="form-error">{markError}</p> : null}

            <div className="supervisor-session-grid">
              <label className="field-label" htmlFor="setup-supervisor-name-input">اسم المشرف</label>
              <input
                id="setup-supervisor-name-input"
                className="field-input"
                type="text"
                value={supervisorName}
                onChange={(event) => setSupervisorName(event.target.value)}
                placeholder="اكتب اسم المشرف"
              />

              <label className="field-label" htmlFor="setup-supervisor-attendance-type">نوع التسجيل</label>
              <select
                id="setup-supervisor-attendance-type"
                className="field-input"
                value={attendanceType}
                onChange={(event) => setAttendanceType(event.target.value)}
              >
                <option value="">اختر نوع التسجيل</option>
                {SUPERVISOR_ATTENDANCE_OPTIONS.map((option) => (
                  <option key={`setup-${option.value}`} value={option.value}>{option.label}</option>
                ))}
              </select>

              {attendanceTypeRequiresRouteCode ? (
                <>
                  <label className="field-label" htmlFor="setup-supervisor-route-code">كود خط المشرف</label>
                  <select
                    id="setup-supervisor-route-code"
                    className="field-input"
                    value={supervisorRouteCode}
                    onChange={(event) => setSupervisorRouteCode(event.target.value)}
                  >
                    <option value="">اختر كود الخط (B1-B28)</option>
                    {SUPERVISOR_ROUTE_OPTIONS.map((code) => (
                      <option key={`setup-${code}`} value={code}>{code}</option>
                    ))}
                  </select>
                </>
              ) : null}

              {attendanceTypeNeedsSchedule ? (
                <>
                  <label className="field-label" htmlFor="setup-supervisor-schedule">الباص</label>
                  <select
                    id="setup-supervisor-schedule"
                    className="field-input"
                    value={selectedScheduleId}
                    onChange={(event) => setSelectedScheduleId(event.target.value)}
                  >
                    <option value="">اختر باص من القائمة</option>
                    {attendanceScheduleOptions.map((item) => (
                      <option key={`schedule-${item.id}`} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </>
              ) : null}
            </div>

            <div className="hero-actions">
              <button className="btn btn-primary" type="button" onClick={handleSaveSupervisorSetup}>
                حفظ وبدء التسجيل
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {scannerModalOpen ? (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="ماسح الباركود" onClick={handleScannerModalOverlayClick}>
          <div className="admin-modal supervisor-scanner-modal">
            <div className="scanner-modal-head">
              <h3>
                {scannerMode === 'bulk'
                  ? 'التسجيل الجماعي عبر الكاميرا'
                  : isDirectScanModeActive
                    ? 'اسكان التسجيل المباشر'
                    : 'اسكان باركود الطالب'}
              </h3>
              <button className="scanner-modal-close-btn" type="button" onClick={closeScannerModal} aria-label="إغلاق الماسح" title="إغلاق">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>

            <div className="scanner-stage">
              <video ref={videoRef} className="scanner-video" muted playsInline autoPlay />
              <div className="scanner-overlay" aria-hidden="true">
                <div className="scanner-guide" />
              </div>
            </div>

            <span className={`scanner-status-pill scanner-status-pill-inline ${cameraActive ? 'on' : ''}`}>
              {cameraActive ? 'الكاميرا تعمل' : 'الكاميرا متوقفة'}
            </span>
            <p className="hint-text">
              {scannerMode === 'bulk'
                ? 'وجّه كل باركود داخل الإطار لإضافته لقائمة التسجيل الجماعي.'
                : isDirectScanModeActive
                  ? 'وجّه الباركود داخل الإطار وسيتم حفظ الحضور تلقائيًا فور القراءة.'
                  : 'وجّه الباركود داخل الإطار وسيتم التقاط ID تلقائيًا.'}
            </p>
            {scannerHint ? <p className="hint-text">{scannerHint}</p> : null}
            {cameraError ? <p className="form-error">{cameraError}</p> : null}

            {scannerMode === 'bulk' ? (
              <div className="supervisor-bulk-modal-panel">
                <div className="supervisor-bulk-modal-head">
                  <strong>الطلاب الممسوحون: {bulkScannedIds.length}</strong>
                  <button className="btn btn-secondary" type="button" onClick={handleClearBulkIds} disabled={bulkScannedIds.length === 0}>مسح الكل</button>
                </div>

                {bulkScannedIds.length === 0 ? <p className="hint-text">لا توجد باركودات مضافة بعد.</p> : null}

                {bulkScannedIds.length > 0 ? (
                  <div className="supervisor-bulk-id-list">
                    {bulkScannedIds.map((studentId) => {
                      const student = studentsById.get(studentId);
                      return (
                        <article key={`bulk-${studentId}`} className="supervisor-bulk-id-item">
                          <div>
                            <strong>{student?.fullName || 'طالب غير موجود'}</strong>
                            <p>ID: {studentId}</p>
                          </div>
                          <button className="btn btn-secondary" type="button" onClick={() => handleRemoveBulkId(studentId)}>حذف</button>
                        </article>
                      );
                    })}
                  </div>
                ) : null}

                <div className="hero-actions">
                  <button className="btn btn-primary" type="button" onClick={() => void handleConfirmBulkAttendance()} disabled={bulkMarkingAttendance || bulkScannedIds.length === 0}>
                    {bulkMarkingAttendance ? 'جارٍ حفظ التسجيل الجماعي...' : 'تأكيد التسجيل الجماعي'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {imagePreviewOpen && cardImageSrc ? (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="صورة بطاقة الطالب" onClick={handleImageModalOverlayClick}>
          <div className="admin-modal supervisor-image-preview-modal">
            <div className="admin-modal-head">
              <h3>بطاقة الطالب</h3>
              <div className="admin-modal-head-actions">
                <button className="btn btn-secondary" type="button" onClick={closeImagePreview}>إغلاق</button>
              </div>
            </div>
            <div className="supervisor-image-preview-wrap">
              <img className="supervisor-image-preview" src={cardImageSrc} alt={`بطاقة ${selectedStudent?.fullName || 'طالب'}`} loading="lazy" />
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

export default SupervisorScannerPage;
