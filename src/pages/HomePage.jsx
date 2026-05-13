import { useEffect, useMemo, useRef, useState } from 'react';
import HeroCard from '../components/HeroCard';
import LoadingScreen from '../components/LoadingScreen';
import {
  fetchActiveWeeklyWindow,
  fetchStudentWeeklyAttendance,
  submitStudentWeeklyAttendance
} from '../services/weeklyAttendanceService';
import { fetchBookingControlConfig } from '../services/adminService';
import {
  cancelStudentBooking,
  cleanupOldBusBookingsBeforeDate,
  fetchAvailableBuses,
  fetchStudentBooking,
  submitBusBooking
} from '../services/bookingService';
import {
  playCancelSound,
  playConfirmSound,
  playDeselectionSound,
  playErrorSound,
  playLogoutSound,
  playNavigationSound,
  playSelectionSound,
  playSuccessSound,
  playWelcomeSound,
  primeSound
} from '../utils/soundUtils';
import { loginStudentViaApi } from '../services/studentAuthService';
import { getArabicWeekday } from '../utils/scheduleUtils';
import StudentDashboardPage from './StudentDashboardPage';
import WeeklyAttendancePage from './WeeklyAttendancePage';
import BusBookingPage from './BusBookingPage';

function HomePage({ onOpenAdmin }) {
  const REMEMBERED_LOGIN_KEY = 'obus.rememberedLogin';
  const USE_LOGIN_API = import.meta.env.VITE_USE_LOGIN_API !== 'false';
  const allWeekDays = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

  function normalizeToAsciiDigits(value) {
    const raw = String(value || '');
    let normalized = '';

    for (const char of raw) {
      const code = char.charCodeAt(0);
      if (code >= 48 && code <= 57) {
        normalized += char;
        continue;
      }

      if (code >= 0x0660 && code <= 0x0669) {
        normalized += String(code - 0x0660);
        continue;
      }

      if (code >= 0x06f0 && code <= 0x06f9) {
        normalized += String(code - 0x06f0);
      }
    }

    return normalized;
  }

  function getTodayLocalDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function addDaysToLocalDate(dateValue, daysToAdd) {
    const match = String(dateValue || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
      return String(dateValue || '');
    }

    const [, yearStr, monthStr, dayStr] = match;
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const day = Number(dayStr);
    const date = new Date(year, monthIndex, day, 12, 0, 0, 0);
    date.setDate(date.getDate() + Number(daysToAdd || 0));

    const nextYear = date.getFullYear();
    const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
    const nextDay = String(date.getDate()).padStart(2, '0');
    return `${nextYear}-${nextMonth}-${nextDay}`;
  }

  function buildBookingContextTitle(bookingType, serviceDateValue, todayDateValue) {
    const normalizedType = String(bookingType || '').trim();
    const normalizedServiceDate = String(serviceDateValue || '').trim();
    const normalizedTodayDate = String(todayDateValue || '').trim();
    const tomorrowDate = addDaysToLocalDate(normalizedTodayDate, 1);

    const dayLabel = normalizedServiceDate === tomorrowDate ? 'غدًا' : 'اليوم';
    const typeLabel = normalizedType === 'late' ? 'المتأخر' : 'البدري';
    return `حجز باص ${dayLabel} ${typeLabel}`;
  }

  function buildBookingMovementDayLabel(serviceDateValue, todayDateValue) {
    const normalizedServiceDate = String(serviceDateValue || '').trim();
    const normalizedTodayDate = String(todayDateValue || '').trim();
    const tomorrowDate = addDaysToLocalDate(normalizedTodayDate, 1);
    return normalizedServiceDate === tomorrowDate ? 'التحرك غدًا' : 'التحرك اليوم';
  }

  function normalizeArabicDayName(dayName) {
    const dayValue = dayName && typeof dayName === 'object'
      ? (dayName.dayName || dayName.day || dayName.dayLabel || dayName.name || dayName.value || '')
      : dayName;

    const asText = String(dayValue || '').trim();
    const asDateMatch = asText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (asDateMatch) {
      const normalizedFromDate = getArabicWeekday(asText);
      return normalizeArabicDayName(normalizedFromDate);
    }

    const normalizedRaw = asText
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u0652]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي');

    const legacyDayMap = {
      sunday: 'الاحد',
      sun: 'الاحد',
      monday: 'الاثنين',
      mon: 'الاثنين',
      tuesday: 'الثلاثاء',
      tue: 'الثلاثاء',
      tues: 'الثلاثاء',
      wednesday: 'الاربعاء',
      wed: 'الاربعاء',
      thursday: 'الخميس',
      thu: 'الخميس',
      thur: 'الخميس',
      thurs: 'الخميس',
      friday: 'الجمعة',
      fri: 'الجمعة',
      saturday: 'السبت'
      ,sat: 'السبت'
      ,0: 'الاحد'
      ,1: 'الاثنين'
      ,2: 'الثلاثاء'
      ,3: 'الاربعاء'
      ,4: 'الخميس'
      ,5: 'الجمعة'
      ,6: 'السبت'
    };

    return legacyDayMap[normalizedRaw] || normalizedRaw;
  }

  function formatCompactArabicList(items, maxVisible = 3) {
    const normalizedItems = Array.from(new Set((Array.isArray(items) ? items : [])
      .map((item) => String(item || '').trim())
      .filter(Boolean)));

    if (normalizedItems.length === 0) {
      return '';
    }

    if (normalizedItems.length <= maxVisible) {
      return normalizedItems.join('، ');
    }

    const visibleItems = normalizedItems.slice(0, maxVisible).join('، ');
    const hiddenCount = normalizedItems.length - maxVisible;
    return `${visibleItems} +${hiddenCount}`;
  }

  function getBookingTypeArabicLabel(bookingType) {
    return bookingType === 'late' ? 'المتأخر' : 'البدري';
  }

  function normalizeSubscriptionLabel(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u0652]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, '');
  }

  function canBypassWeeklyAttendanceForEarlyBooking(student, bookingType) {
    if (bookingType !== 'early') {
      return false;
    }

    const subscription = normalizeSubscriptionLabel(student?.subscriptionType);
    // السماح بالحجز إذا كان الاشتراك "الاسبوعية" أو "الانتقالات الداخلية + الأسبوعية" أو أي تركيبة مشابهة
    return (
      subscription === 'اسبوعي' ||
      subscription === 'الاسبوعية' ||
      subscription === 'الانتقالاتالداخلية+الاسبوعية' ||
      subscription === 'الانتقالاتالداخلية+الاسبوعيه' ||
      subscription === 'الانتقالاتالداخلية+الأسبوعية' ||
      subscription === 'الانتقالاتالداخلية+الأسبوعيه' ||
      subscription.includes('اسبوعي') ||
      subscription.includes('الاسبوعية') ||
      subscription.includes('الانتقالاتالداخلية+الاسبوعية') ||
      subscription.includes('الانتقالات الداخلية + الأسبوعية')
    );
  }

  const [studentId, setStudentId] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [activeStudent, setActiveStudent] = useState(null);
  const [isLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentScreen, setCurrentScreen] = useState('الرئيسية');

  const [weeklyWindow, setWeeklyWindow] = useState(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklySubmitted, setWeeklySubmitted] = useState(false);
  const [selectedDays, setSelectedDays] = useState([]);
  const [dayRouteMap, setDayRouteMap] = useState({});
  const [routeOptions, setRouteOptions] = useState([]);
  const [weeklyMessage, setWeeklyMessage] = useState('');
  const [weeklyError, setWeeklyError] = useState('');
  const [weeklySubmitting, setWeeklySubmitting] = useState(false);
  const [weeklyGender, setWeeklyGender] = useState('');
  const [dayGenderMap, setDayGenderMap] = useState({});

  const [bookingDate, setBookingDate] = useState(getTodayLocalDate());
  const [bookingContextTitle, setBookingContextTitle] = useState('');
  const [bookingMovementDayLabel, setBookingMovementDayLabel] = useState('');
  const [busOptions, setBusOptions] = useState([]);
  const [busLoading, setBusLoading] = useState(false);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [currentBooking, setCurrentBooking] = useState(null);
  const [bookingAllowed, setBookingAllowed] = useState(false);
  const [bookingRouteForToday, setBookingRouteForToday] = useState('');
  const [bookingRouteCodeForToday, setBookingRouteCodeForToday] = useState('');
  const [hasWeeklyAttendanceRecord, setHasWeeklyAttendanceRecord] = useState(false);
  const [bookingMessage, setBookingMessage] = useState('');
  const [bookingError, setBookingError] = useState('');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [installing, setInstalling] = useState(false);
  const [installHint, setInstallHint] = useState('');
  const [isAppInstalled, setIsAppInstalled] = useState(() => {
    if (typeof window === 'undefined') {
      return false;
    }

    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  });
  const [isOffline, setIsOffline] = useState(() => {
    if (typeof navigator === 'undefined') {
      return false;
    }

    return !navigator.onLine;
  });
  const [offlineHint, setOfflineHint] = useState('');
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const logoTapCountRef = useRef(0);
  const logoTapTimeoutRef = useRef(null);
  const transitionTimeoutRef = useRef(null);
  const welcomeToastTimerRef = useRef(null);
  const [showWelcomeToast, setShowWelcomeToast] = useState(false);
  const [pendingWelcomeToast, setPendingWelcomeToast] = useState(false);
  const [isWelcomeToastLeaving, setIsWelcomeToastLeaving] = useState(false);

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
      setOfflineHint('✅ رجع الاتصال بالإنترنت. يمكنك المتابعة الآن.');
      playSuccessSound();
    }

    function handleOffline() {
      setIsOffline(true);
      setOfflineHint('🚫 لا يوجد اتصال بالإنترنت حالياً.');
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    function handleBeforeInstallPrompt(event) {
      event.preventDefault();
      setInstallPromptEvent(event);
    }

    function handleAppInstalled() {
      setIsAppInstalled(true);
      setInstallPromptEvent(null);
      setInstallHint('');
    }

    function handleDisplayModeChange(event) {
      if (event.matches) {
        setIsAppInstalled(true);
        setInstallPromptEvent(null);
      }
    }

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    mediaQuery.addEventListener('change', handleDisplayModeChange);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleRetryConnection() {
    primeSound();
    playNavigationSound();
    setOfflineHint('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setOfflineHint('لا يزال الاتصال مقطوعًا. تأكد من الشبكة ثم حاول مرة أخرى.');
      return;
    }

    try {
      setRetryingConnection(true);
      setIsOffline(false);
      setRetryNonce((previous) => previous + 1);
      setOfflineHint('✅ تمت إعادة المحاولة، جاري تحديث البيانات.');
    } finally {
      setRetryingConnection(false);
    }
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(REMEMBERED_LOGIN_KEY);
      if (!raw) {
        return;
      }

      const saved = JSON.parse(raw);
      const savedStudentId = String(saved?.studentId || '').trim();
      const savedPhone = String(saved?.phoneNumber || '').trim();

      if (savedStudentId && savedPhone) {
        setStudentId(savedStudentId);
        setPhoneNumber(savedPhone);
        setRememberMe(true);
      }
    } catch (_error) {
      window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    }
  }, [retryNonce]);

  useEffect(() => {
    let isMounted = true;

    async function loadRoutes() {
      try {
        const response = await fetch('/data/Routes/routes.json');
        if (!response.ok) {
          throw new Error('Failed to load routes.');
        }

        const payload = await response.json();
        if (isMounted) {
          setRouteOptions(Array.isArray(payload) ? payload : []);
        }
      } catch (_error) {
        if (isMounted) {
          setRouteOptions([]);
        }
      }
    }

    loadRoutes();

    return () => {
      isMounted = false;
    };
  }, []);

  const activeBookingType = useMemo(() => {
    if (currentScreen === 'حجز باص بدري') {
      return 'early';
    }

    if (currentScreen === 'حجز باص متأخر') {
      return 'late';
    }

    return null;
  }, [currentScreen]);

  const openDays = useMemo(() => {
    const sorted = (days) => [...days].sort((a, b) => allWeekDays.indexOf(a) - allWeekDays.indexOf(b));

    if (Array.isArray(weeklyWindow?.openDays) && weeklyWindow.openDays.length > 0) {
      return sorted(weeklyWindow.openDays);
    }

    return sorted(allWeekDays);
  }, [weeklyWindow]);

  const isWeeklyClosed = useMemo(() => {
    if (!weeklyWindow?.isOpen) {
      return true;
    }

    if (!weeklyWindow?.closesAt) {
      return false;
    }

    return new Date() > weeklyWindow.closesAt;
  }, [weeklyWindow]);

  const mixedRouteCodes = useMemo(
    () => (Array.isArray(weeklyWindow?.mixedRouteCodes) ? weeklyWindow.mixedRouteCodes.map((item) => String(item).trim()) : []),
    [weeklyWindow]
  );

  const isMixedRouteCode = (routeCodeValue) => {
    const key = String(routeCodeValue || '').trim();
    if (!key) {
      return false;
    }

    return mixedRouteCodes.includes(key);
  };

  const studentRouteIsMixed = useMemo(
    () => isMixedRouteCode(activeStudent?.routeCode),
    [activeStudent, mixedRouteCodes]
  );

  function normalizePhone(phone) {
    return normalizeToAsciiDigits(phone).replace(/\D/g, '');
  }

  function getWelcomeDisplayName(fullName) {
    const parts = String(fullName || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (parts.length === 0) {
      return '';
    }

    return parts.slice(0, 2).join(' ');
  }

  async function handleLogin(event) {
    event.preventDefault();
    primeSound();
    setError('');

    const cleanPhone = normalizePhone(phoneNumber);
    const cleanStudentId = normalizeToAsciiDigits(studentId).replace(/\D/g, '');

    if (!cleanStudentId || !cleanPhone) {
      setError('اكتب الرقم الجامعي ورقم الهاتف أولاً.');
      playErrorSound();
      return;
    }

    if (!cleanPhone.startsWith('01') || cleanPhone.length !== 11) {
      setError('رقم الهاتف يجب أن يبدأ بـ 01 ويتكون من 11 رقم.');
      playErrorSound();
      return;
    }

    let matchedStudent = null;

    if (USE_LOGIN_API) {
      try {
        matchedStudent = await loginStudentViaApi({
          studentId: cleanStudentId,
          phoneNumber: cleanPhone
        });
      } catch (apiError) {
        const isInvalidCredentials = apiError instanceof Error && apiError.code === 'INVALID_CREDENTIALS';
        if (isInvalidCredentials) {
          setError('البيانات غير صحيحة. تأكد من الرقم الجامعي ورقم الهاتف.');
          playErrorSound();
          return;
        }

        setError('خدمة تسجيل الحضور غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.');
        playErrorSound();
        return;
      }
    } else {
      setError('تسجيل الدخول عبر الخادم غير مفعل حاليًا.');
      playErrorSound();
      return;
    }

    if (!matchedStudent) {
      setError('البيانات غير صحيحة. تأكد من الرقم الجامعي ورقم الهاتف.');
      playErrorSound();
      return;
    }

    playConfirmSound();

    if (rememberMe) {
      window.localStorage.setItem(
        REMEMBERED_LOGIN_KEY,
        JSON.stringify({
          studentId: cleanStudentId,
          phoneNumber: cleanPhone
        })
      );
    } else {
      window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    }

    setScreenTransitionLoading(true);
    setActiveStudent(matchedStudent);
    setPendingWelcomeToast(true);
    setInstallHint('');
    if (transitionTimeoutRef.current) {
      clearTimeout(transitionTimeoutRef.current);
    }
    transitionTimeoutRef.current = setTimeout(() => {
      setScreenTransitionLoading(false);
      transitionTimeoutRef.current = null;
    }, 650);
  }

  function handleLogout() {
    primeSound();
    playLogoutSound();

    let nextStudentId = '';
    let nextPhone = '';

    if (rememberMe) {
      try {
        const raw = window.localStorage.getItem(REMEMBERED_LOGIN_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          nextStudentId = String(saved?.studentId || '').trim();
          nextPhone = String(saved?.phoneNumber || '').trim();
        }
      } catch (_error) {
        window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
      }
    }

    window.setTimeout(() => {
      setActiveStudent(null);
      setStudentId(nextStudentId);
      setPhoneNumber(nextPhone);
      setError('');
      setCurrentScreen('الرئيسية');
      setWeeklyWindow(null);
      setWeeklySubmitted(false);
      setSelectedDays([]);
      setDayRouteMap({});
      setWeeklyMessage('');
      setWeeklyError('');
      setWeeklyGender('');
      setDayGenderMap({});
      setBusOptions([]);
      setSelectedBusId('');
      setCurrentBooking(null);
      setBookingAllowed(false);
      setBookingRouteForToday('');
      setBookingRouteCodeForToday('');
      setBookingContextTitle('');
      setBookingMovementDayLabel('');
      setHasWeeklyAttendanceRecord(false);
      setBookingMessage('');
      setBookingError('');
      setShowWelcomeToast(false);
      setPendingWelcomeToast(false);
      setIsWelcomeToastLeaving(false);
      if (welcomeToastTimerRef.current) {
        clearTimeout(welcomeToastTimerRef.current);
        welcomeToastTimerRef.current = null;
      }
    }, 45);
  }

  function handleRememberMeChange(nextValue) {
    const enabled = Boolean(nextValue);
    if (enabled) {
      playSelectionSound();
    } else {
      playDeselectionSound();
    }
    setRememberMe(enabled);

    if (!enabled) {
      window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    }
  }

  async function handleInstallApp() {
    primeSound();
    playNavigationSound();
    setInstallHint('');

    if (isAppInstalled) {
      return;
    }

    if (installPromptEvent) {
      try {
        setInstalling(true);
        await installPromptEvent.prompt();
        const choice = await installPromptEvent.userChoice;
        if (choice?.outcome === 'accepted') {
          setIsAppInstalled(true);
          setInstallHint('');
        }
      } catch (_error) {
        setInstallHint('تعذر إظهار نافذة التثبيت الآن. حاول مرة أخرى.');
      } finally {
        setInstallPromptEvent(null);
        setInstalling(false);
      }

      return;
    }

    setInstallHint('إذا لم يظهر زر التثبيت تلقائيًا، افتح قائمة المتصفح واختر "Add to Home Screen".');
  }

  function openScreen(screenName) {
    if (screenName === currentScreen) {
      return;
    }

    primeSound();
    playNavigationSound();

    if (transitionTimeoutRef.current) {
      clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
    }

    setScreenTransitionLoading(true);
    setCurrentScreen(screenName);
    setWeeklyMessage('');
    setWeeklyError('');
    setBookingMessage('');
    setBookingError('');

    transitionTimeoutRef.current = setTimeout(() => {
      setScreenTransitionLoading(false);
      transitionTimeoutRef.current = null;
    }, 650);
  }

  function handleLogoTap() {
    logoTapCountRef.current += 1;

    if (logoTapTimeoutRef.current) {
      clearTimeout(logoTapTimeoutRef.current);
    }

    logoTapTimeoutRef.current = setTimeout(() => {
      logoTapCountRef.current = 0;
    }, 2500);

    if (logoTapCountRef.current >= 5) {
      logoTapCountRef.current = 0;
      onOpenAdmin();
      if (logoTapTimeoutRef.current) {
        clearTimeout(logoTapTimeoutRef.current);
        logoTapTimeoutRef.current = null;
      }
    }
  }

  useEffect(() => {
    let isMounted = true;

    async function loadWeeklyData() {
      if (!activeStudent || currentScreen !== 'تسجيل الحضور الأسبوعي') {
        return;
      }

      try {
        setWeeklyLoading(true);
        setWeeklyError('');
        const weeklyData = await fetchActiveWeeklyWindow();

        if (!isMounted) {
          return;
        }

        setWeeklyWindow(weeklyData);

        if (weeklyData?.weekKey) {
          const attendanceRecord = await fetchStudentWeeklyAttendance(activeStudent.studentId, weeklyData.weekKey);
          if (isMounted) {
            const alreadySubmitted = Boolean(attendanceRecord);
            setWeeklySubmitted(alreadySubmitted);

            const windowDays = Array.isArray(weeklyData?.openDays) && weeklyData.openDays.length > 0
              ? [...weeklyData.openDays].sort((a, b) => allWeekDays.indexOf(a) - allWeekDays.indexOf(b))
              : [...allWeekDays];

            const storedSelectedDays = Array.isArray(attendanceRecord?.selectedDays)
              ? attendanceRecord.selectedDays
              : [];

            const normalizedSelected = storedSelectedDays
              .filter((dayName) => windowDays.includes(dayName))
              .sort((a, b) => allWeekDays.indexOf(a) - allWeekDays.indexOf(b));

            setSelectedDays(normalizedSelected);

            const defaultRouteForStudent = {
              route: activeStudent.route || '',
              routeCode: activeStudent.routeCode || ''
            };

            const existingDaySelections = Array.isArray(attendanceRecord?.daySelections)
              ? attendanceRecord.daySelections
              : [];

            const nextDayRouteMap = {};
            const nextDayGenderMap = {};
            for (const dayName of windowDays) {
              const found = existingDaySelections.find((item) => item?.dayName === dayName);
              nextDayRouteMap[dayName] = {
                route: found?.route || defaultRouteForStudent.route,
                routeCode: found?.routeCode || defaultRouteForStudent.routeCode
              };
              nextDayGenderMap[dayName] = found?.gender || '';
            }

            setDayRouteMap(nextDayRouteMap);
            setDayGenderMap(nextDayGenderMap);
            setWeeklyGender(attendanceRecord?.selectedGender || '');
          }
        } else if (isMounted) {
          setWeeklySubmitted(false);
          setSelectedDays([]);
          setDayRouteMap({});
          setDayGenderMap({});
          setWeeklyGender('');
        }
      } catch (windowError) {
        if (isMounted) {
          setWeeklyError('تعذر تحميل الأسبوع الحالي من الإدارة.');
          playErrorSound();
        }
      } finally {
        if (isMounted) {
          setWeeklyLoading(false);
        }
      }
    }

    loadWeeklyData();

    return () => {
      isMounted = false;
    };
  }, [activeStudent, currentScreen, retryNonce]);

  useEffect(() => {
    let isMounted = true;

    async function loadBusOptions() {
      if (!activeStudent || !activeBookingType) {
        return;
      }

      try {
        setBusLoading(true);
        setBookingError('');
        setBookingMessage('');
        setSelectedBusId('');
        setCurrentBooking(null);
        setBookingAllowed(false);
        setBookingRouteForToday('');
        setBookingRouteCodeForToday('');
        setBookingContextTitle('');
        setBookingMovementDayLabel('');

        const bookingControl = await fetchBookingControlConfig();
        const bookingTypeAllowed = activeBookingType === 'early'
          ? bookingControl.earlyEnabled
          : bookingControl.lateEnabled;

        const todayDate = getTodayLocalDate();
        const tomorrowDate = addDaysToLocalDate(todayDate, 1);
        const candidateServiceDates = [todayDate, tomorrowDate];
        const serviceDate = candidateServiceDates[0] || todayDate;
        const canBypassWeeklyAttendance = canBypassWeeklyAttendanceForEarlyBooking(activeStudent, activeBookingType);

        if (isMounted) {
          setBookingDate(serviceDate);
        }

        if (bookingControl.autoCleanupOldBookings) {
          await cleanupOldBusBookingsBeforeDate(todayDate);
        }

        if (!bookingTypeAllowed) {
          if (isMounted) {
            setBusOptions([]);
            setBookingError(activeBookingType === 'early'
              ? 'الحجز على الباص البدري مغلق حاليًا من الإدارة.'
              : 'الحجز على الباص المتأخر مغلق حاليًا من الإدارة.');
            playErrorSound();
          }
          return;
        }

        const weeklyData = await fetchActiveWeeklyWindow();
        if (!weeklyData?.weekKey && !canBypassWeeklyAttendance) {
          if (isMounted) {
            setBusOptions([]);
            setBookingError('يجب تسجيل الحضور الأسبوعي أولاً قبل الحجز.');
            playErrorSound();
          }
          return;
        }

        const attendanceRecord = weeklyData?.weekKey
          ? await fetchStudentWeeklyAttendance(activeStudent.studentId, weeklyData.weekKey)
          : null;
        if (!attendanceRecord && !canBypassWeeklyAttendance) {
          if (isMounted) {
            setBusOptions([]);
            setHasWeeklyAttendanceRecord(false);
            setBookingError('سجّل حضورك الأسبوعي أولاً ثم ادخل خدمة الحجز.');
            playErrorSound();
          }
          return;
        }

        if (isMounted) {
          setHasWeeklyAttendanceRecord(Boolean(attendanceRecord));
        }

        const daySelections = Array.isArray(attendanceRecord.daySelections) ? attendanceRecord.daySelections : [];
        const selectedDays = Array.isArray(attendanceRecord.selectedDays) ? attendanceRecord.selectedDays : [];
        const normalizedSelectedDaysSet = new Set(selectedDays.map((dayName) => normalizeArabicDayName(dayName)));

        let hasAnyEligibleDay = false;
        let hasAnyClosedByTimeCandidate = false;
        let resolvedServiceDate = '';
        let resolvedRouteName = '';
        let resolvedRouteCode = '';
        let resolvedOptions = [];
        let resolvedBooking = null;

        for (const candidateDate of candidateServiceDates) {
          const candidateDayName = getArabicWeekday(candidateDate);
          const normalizedCandidateDayName = normalizeArabicDayName(candidateDayName);
          const selectedForCandidate = daySelections.find((item) => {
            const rawDayName = item?.dayName || item?.day || item?.dayLabel || '';
            return normalizeArabicDayName(rawDayName) === normalizedCandidateDayName;
          });
          const includesCandidateByLegacy = Boolean(normalizedCandidateDayName)
            && normalizedSelectedDaysSet.has(normalizedCandidateDayName);
          const includesCandidateBySubscriptionBypass = canBypassWeeklyAttendance && candidateDate === todayDate;

          if (!selectedForCandidate && !includesCandidateByLegacy && !includesCandidateBySubscriptionBypass) {
            continue;
          }

          hasAnyEligibleDay = true;

          const routeName = selectedForCandidate?.route || activeStudent.route || '';
          const routeCode = selectedForCandidate?.routeCode || activeStudent.routeCode || '';

          const [options, studentBooking] = await Promise.all([
            fetchAvailableBuses({
              bookingType: activeBookingType,
              serviceDate: candidateDate,
              routeName,
              routeCode
            }),
            fetchStudentBooking({
              studentId: activeStudent.studentId,
              bookingType: activeBookingType,
              serviceDate: candidateDate
            })
          ]);

          let finalOptions = options;
          if (finalOptions.length === 0) {
            const fallbackOptions = await fetchAvailableBuses({
              bookingType: activeBookingType,
              serviceDate: candidateDate
            });
            finalOptions = fallbackOptions;
          }

          if (finalOptions.length === 0 && !studentBooking) {
            const closedByTimeOptions = await fetchAvailableBuses({
              bookingType: activeBookingType,
              serviceDate: candidateDate,
              routeName,
              routeCode,
              onlyOpenNow: false
            });

            if (closedByTimeOptions.length > 0) {
              hasAnyClosedByTimeCandidate = true;
            }

            continue;
          }

          resolvedServiceDate = candidateDate;
          resolvedRouteName = routeName;
          resolvedRouteCode = routeCode;
          resolvedOptions = finalOptions;
          resolvedBooking = studentBooking;
          break;
        }

        if (!resolvedServiceDate) {
          if (isMounted) {
            setBusOptions([]);
            setCurrentBooking(null);
            setBookingAllowed(false);
            setBookingRouteForToday('');
            setBookingRouteCodeForToday('');
            setBookingContextTitle('');
            setBookingMovementDayLabel('');

            if (!hasAnyEligibleDay) {
              setBookingError(canBypassWeeklyAttendance
                ? 'لا توجد حركة باص بدري متاحة لخطك اليوم.'
                : 'اليوم المتاح للحجز غير متوفر الان.');
            } else if (hasAnyClosedByTimeCandidate) {
              setBookingError('الحجز لهذا الباص غير متاح الآن (خارج وقت الحجز).');
            } else {
              setBookingError('لا توجد باصات متاحة حاليًا لهذا اليوم.');
            }

            playErrorSound();
          }
          return;
        }

        if (isMounted) {
          setBookingDate(resolvedServiceDate);
          setBusOptions(resolvedOptions);
          setCurrentBooking(resolvedBooking);
          setBookingAllowed(true);
          setBookingRouteForToday(resolvedRouteName || resolvedRouteCode || '');
          setBookingRouteCodeForToday(resolvedRouteCode || '');
          setBookingContextTitle(buildBookingContextTitle(activeBookingType, resolvedServiceDate, todayDate));
          setBookingMovementDayLabel(buildBookingMovementDayLabel(resolvedServiceDate, todayDate));

          if (canBypassWeeklyAttendance && !resolvedBooking) {
            setBookingMessage('ℹ️ تم السماح بالحجز المباشر على الباص البدري حسب نوع اشتراكك الأسبوعي.');
          }

          if (resolvedBooking) {
            setSelectedBusId(String(resolvedBooking.scheduleId || ''));
          }
        }
      } catch (fetchError) {
        if (isMounted) {
          setBookingError('تعذر تحميل الباصات المتاحة.');
          playErrorSound();
        }
      } finally {
        if (isMounted) {
          setBusLoading(false);
        }
      }
    }

    loadBusOptions();

    return () => {
      isMounted = false;
    };
  }, [activeStudent, activeBookingType, retryNonce]);

  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
    };
  }, []);

  function toggleDay(dayName) {
    const wasSelected = selectedDays.includes(dayName);
    if (wasSelected) {
      playDeselectionSound();
    } else {
      playSelectionSound();
    }

    setDayRouteMap((previous) => {
      if (previous[dayName]) {
        return previous;
      }

      return {
        ...previous,
        [dayName]: {
          route: activeStudent?.route || '',
          routeCode: activeStudent?.routeCode || ''
        }
      };
    });

    setSelectedDays((previous) => {
      if (previous.includes(dayName)) {
        setDayGenderMap((genderPrevious) => {
          const nextMap = { ...genderPrevious };
          delete nextMap[dayName];
          return nextMap;
        });
        return previous.filter((day) => day !== dayName);
      }

      return [...previous, dayName].sort((a, b) => allWeekDays.indexOf(a) - allWeekDays.indexOf(b));
    });
  }

  function handleDayRouteChange(dayName, routeCodeValue) {
    const routeMatch = routeOptions.find((item) => String(item.routeCode) === String(routeCodeValue));
    if (!routeMatch) {
      playDeselectionSound();
      return;
    }

    playSelectionSound();

    setDayRouteMap((previous) => ({
      ...previous,
      [dayName]: {
        route: routeMatch.route,
        routeCode: routeMatch.routeCode
      }
    }));

    if (!isMixedRouteCode(routeMatch.routeCode)) {
      setDayGenderMap((previous) => ({
        ...previous,
        [dayName]: ''
      }));
    }
  }

  function handleDayGenderChange(dayName, genderValue) {
    if (dayGenderMap?.[dayName] !== genderValue) {
      playSelectionSound();
    }

    setDayGenderMap((previous) => ({
      ...previous,
      [dayName]: genderValue
    }));
  }

  function handleWeeklyGenderChange(nextGender) {
    if (weeklyGender !== nextGender) {
      playSelectionSound();
    }

    setWeeklyGender(nextGender);
  }

  function handleBusSelect(busId) {
    if (String(selectedBusId) !== String(busId)) {
      playSelectionSound();
    }

    setSelectedBusId(busId);
  }

  function handleDismissWeeklyMessage() {
    playDeselectionSound();
    setWeeklyMessage('');
  }

  function handleDismissWeeklyError() {
    playDeselectionSound();
    setWeeklyError('');
  }

  function handleDismissBookingMessage() {
    playDeselectionSound();
    setBookingMessage('');
  }

  function handleDismissBookingError() {
    playDeselectionSound();
    setBookingError('');
  }

  async function handleWeeklySubmit() {
    primeSound();
    setWeeklyError('');
    setWeeklyMessage('');

    if (!activeStudent || !weeklyWindow?.weekKey) {
      setWeeklyError('لا يوجد أسبوع مفتوح للتسجيل الآن.');
      playErrorSound();
      return;
    }

    if (isWeeklyClosed) {
      setWeeklyError('انتهى وقت التسجيل الأسبوعي ولا يمكن التعديل الآن.');
      playErrorSound();
      return;
    }

    if (studentRouteIsMixed && selectedDays.length > 0 && !weeklyGender) {
      setWeeklyError('اختر النوع (شباب أو بنات) لخطك المختلط قبل التسجيل.');
      playErrorSound();
      return;
    }

    const daySelections = selectedDays.map((dayName) => {
      const selectedRoute = dayRouteMap[dayName] || {
        route: activeStudent.route || '',
        routeCode: activeStudent.routeCode || ''
      };
      const requiresGender = isMixedRouteCode(selectedRoute.routeCode);
      const selectedGenderForDay = requiresGender
        ? String(studentRouteIsMixed ? weeklyGender : dayGenderMap?.[dayName] || '')
        : '';

      return {
        dayName,
        route: selectedRoute.route || '',
        routeCode: selectedRoute.routeCode || '',
        gender: selectedGenderForDay
      };
    });

    const hasInvalidRoute = daySelections.some((item) => !item.route || !item.routeCode);
    if (hasInvalidRoute) {
      setWeeklyError('اختر خط الركوب لكل يوم تم تحديده قبل التسجيل.');
      playErrorSound();
      return;
    }

    const hasMissingDayGender = !studentRouteIsMixed && daySelections.some((item) => isMixedRouteCode(item.routeCode) && !item.gender);
    if (hasMissingDayGender) {
      setWeeklyError('اختر النوع (شباب/بنات) لكل يوم اخترت فيه خطًا مختلطًا.');
      playErrorSound();
      return;
    }

    try {
      playConfirmSound();
      setWeeklySubmitting(true);
      const wasSubmittedBefore = weeklySubmitted;
      await submitStudentWeeklyAttendance({
        student: activeStudent,
        weekKey: weeklyWindow.weekKey,
        selectedDays,
        daySelections,
        selectedGender: studentRouteIsMixed ? weeklyGender : '',
        weekLabel: weeklyWindow.weekLabel
      });

      setWeeklySubmitted(true);
      const selectedDaysLabel = formatCompactArabicList(selectedDays, 4);
      const weekLabel = weeklyWindow.weekLabel || weeklyWindow.weekKey || 'الأسبوع الحالي';
      const hasSelectedDays = selectedDays.length > 0;
      setWeeklyMessage(hasSelectedDays
        ? (wasSubmittedBefore
          ? `✅ تم تحديث حضورك في ${weekLabel} للأيام: ${selectedDaysLabel}.`
          : `✅ تم تسجيل حضورك في ${weekLabel} للأيام: ${selectedDaysLabel}.`)
        : (wasSubmittedBefore
          ? `✅ تم تحديث حالتك في ${weekLabel} إلى: غير حاضر هذا الأسبوع.`
          : `✅ تم حفظ حالتك في ${weekLabel}: غير حاضر هذا الأسبوع.`));
      playSuccessSound();
    } catch (submitError) {
      const weekLabel = weeklyWindow.weekLabel || weeklyWindow.weekKey || 'الأسبوع الحالي';
      setWeeklyError(`تعذر حفظ حضورك في ${weekLabel}. حاول مرة أخرى بعد لحظات.`);
      playErrorSound();
    } finally {
      setWeeklySubmitting(false);
    }
  }

  async function handleBookBus() {
    primeSound();
    setBookingError('');
    setBookingMessage('');

    if (!activeStudent || !activeBookingType) {
      setBookingError('الرجاء اختيار نوع الحجز أولاً.');
      playErrorSound();
      return;
    }

    if (!bookingAllowed) {
      setBookingError('لا يمكنك الحجز الآن قبل تسجيل الحضور الأسبوعي لهذا اليوم.');
      playErrorSound();
      return;
    }

    if (currentBooking) {
      setBookingError('لديك حجز قائم بالفعل. يمكنك إلغاؤه أولاً إذا أردت التغيير.');
      playErrorSound();
      return;
    }

    if (!selectedBusId) {
      setBookingError('اختر باصًا أولاً.');
      playErrorSound();
      return;
    }

    try {
      const selectedBus = busOptions.find((bus) => String(bus.id) === String(selectedBusId));
      const selectedBusName = selectedBus?.busName || 'باص بدون اسم';
      const selectedDepartureTime = selectedBus?.departureTime || 'وقت غير محدد';
      const selectedRouteName = selectedBus?.routeName || bookingRouteForToday || activeStudent.route || 'خط غير محدد';
      const bookingTypeLabel = getBookingTypeArabicLabel(activeBookingType);

      playConfirmSound();
      setBookingSubmitting(true);
      await submitBusBooking({
        student: activeStudent,
        scheduleId: selectedBusId,
        bookingType: activeBookingType,
        serviceDate: bookingDate
      });

      setBookingMessage(
        `🎉 تم تأكيد حجز الباص ${bookingTypeLabel}: ${selectedBusName} (${selectedDepartureTime}) على خط ${selectedRouteName}${bookingMovementDayLabel ? ` - ${bookingMovementDayLabel}` : ''}.`
      );
      const options = await fetchAvailableBuses({
        bookingType: activeBookingType,
        serviceDate: bookingDate,
        routeName: bookingRouteForToday || activeStudent.route,
        routeCode: bookingRouteCodeForToday || activeStudent.routeCode
      });
      setBusOptions(options);
      const newBooking = await fetchStudentBooking({
        studentId: activeStudent.studentId,
        bookingType: activeBookingType,
        serviceDate: bookingDate
      });
      setCurrentBooking(newBooking);
      setSelectedBusId('');
      playSuccessSound();
    } catch (bookError) {
      if (bookError instanceof Error && bookError.message === 'NO_SEATS') {
        setBookingError('عذرًا، اكتملت المقاعد في الباص الذي اخترته. اختر باصًا آخر متاحًا.');
      } else if (bookError instanceof Error && bookError.message === 'BOOKING_NOT_OPEN') {
        setBookingError('تعذر تأكيد الحجز لأن نافذة الحجز لهذا الباص مغلقة الآن.');
      } else if (bookError instanceof Error && bookError.message === 'ALREADY_BOOKED') {
        setBookingError('تم رفض الطلب لأن لديك حجزًا قائمًا بالفعل لنفس النوع واليوم.');
      } else if (bookError instanceof Error && bookError.message === 'SCHEDULE_NOT_FOUND') {
        setBookingError('الباص المختار لم يعد متاحًا الآن. حدّث القائمة ثم اختر باصًا آخر.');
      } else {
        setBookingError('تعذر تنفيذ طلب تأكيد الحجز حاليًا. حاول مرة أخرى.');
      }
      playErrorSound();
    } finally {
      setBookingSubmitting(false);
    }
  }

  async function handleCancelBooking() {
    primeSound();
    setBookingError('');
    setBookingMessage('');

    if (!activeStudent || !activeBookingType) {
      setBookingError('الرجاء اختيار نوع الحجز أولاً.');
      playErrorSound();
      return;
    }

    try {
      const bookingToCancel = currentBooking;
      const cancelBusName = bookingToCancel?.busName || 'الباص الحالي';
      const cancelDepartureTime = bookingToCancel?.departureTime || 'وقت غير محدد';
      const cancelRouteName = bookingToCancel?.scheduleRouteName || bookingRouteForToday || activeStudent.route || 'خط غير محدد';

      playConfirmSound();
      setBookingSubmitting(true);
      await cancelStudentBooking({
        studentId: activeStudent.studentId,
        bookingType: activeBookingType,
        serviceDate: bookingDate
      });

      const options = await fetchAvailableBuses({
        bookingType: activeBookingType,
        serviceDate: bookingDate,
        routeName: bookingRouteForToday || activeStudent.route,
        routeCode: bookingRouteCodeForToday || activeStudent.routeCode
      });

      setBusOptions(options);
      setCurrentBooking(null);
      setSelectedBusId('');
      setBookingMessage(`✅ تم إلغاء حجزك على ${cancelBusName} (${cancelDepartureTime}) بخط ${cancelRouteName} بنجاح.`);
      playCancelSound();
    } catch (cancelError) {
      if (cancelError instanceof Error && cancelError.message === 'BOOKING_NOT_FOUND') {
        setCurrentBooking(null);
        setBookingError('لا يوجد حجز قائم لإلغائه. يبدو أنه تم إلغاؤه بالفعل.');
      } else {
        setBookingError('تعذر تنفيذ طلب إلغاء الحجز حاليًا. حاول مرة أخرى.');
      }
      playErrorSound();
    } finally {
      setBookingSubmitting(false);
    }
  }

  const bookingTitle = currentScreen === 'حجز باص بدري' ? '🌅 حجز الباص البدري' : '🌙 حجز الباص المتأخر';
  const [screenTransitionLoading, setScreenTransitionLoading] = useState(false);

  const showPageTransitionLoader = Boolean(activeStudent) && screenTransitionLoading;

  const transitionLoadingTitle = currentScreen === 'تسجيل الحضور الأسبوعي'
    ? 'جارٍ تجهيز صفحة الحضور الأسبوعي...'
    : currentScreen === 'حجز باص بدري'
      ? 'جارٍ تجهيز خدمة باص بدري...'
      : currentScreen === 'حجز باص متأخر'
        ? 'جارٍ تجهيز خدمة باص متأخر...'
        : 'جارٍ تجهيز الصفحة...';

  useEffect(() => {
    if (!activeStudent || !pendingWelcomeToast || showPageTransitionLoader) {
      return;
    }

    setShowWelcomeToast(true);
    playWelcomeSound();
    setIsWelcomeToastLeaving(false);
    setPendingWelcomeToast(false);

    if (welcomeToastTimerRef.current) {
      clearTimeout(welcomeToastTimerRef.current);
    }

    welcomeToastTimerRef.current = setTimeout(() => {
      setIsWelcomeToastLeaving(true);
      welcomeToastTimerRef.current = setTimeout(() => {
        setShowWelcomeToast(false);
        setIsWelcomeToastLeaving(false);
        welcomeToastTimerRef.current = null;
      }, 320);
    }, 3000);
  }, [activeStudent, pendingWelcomeToast, showPageTransitionLoader]);

  useEffect(() => {
    if (!showWelcomeToast) {
      return undefined;
    }

    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement) {
      activeElement.blur();
    }

    const blockKeys = new Set(['Tab', 'Enter', ' ']);
    const handleKeydown = (event) => {
      if (blockKeys.has(event.key)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    document.addEventListener('keydown', handleKeydown, true);

    return () => {
      document.removeEventListener('keydown', handleKeydown, true);
    };
  }, [showWelcomeToast]);

  useEffect(() => {
    return () => {
      if (welcomeToastTimerRef.current) {
        clearTimeout(welcomeToastTimerRef.current);
      }
    };
  }, []);

  if (isLoading) {
    return <LoadingScreen />;
  }

  return (
    <main className="app-shell">
      {isOffline || offlineHint ? (
        <div className={`offline-banner ${isOffline ? 'offline-banner-danger' : 'offline-banner-info'}`} role="status" aria-live="polite">
          <div className="offline-banner-text">
            <strong>{isOffline ? '⚠️ وضع عدم الاتصال' : '🔄 حالة الاتصال'}</strong>
            <span>
              {isOffline
                ? 'الاتصال بالإنترنت غير متاح الآن. بعض الخدمات لن تعمل حتى رجوع الشبكة.'
                : (offlineHint || 'تم التحقق من الاتصال بنجاح.')}
            </span>
          </div>
          <button
            className="btn btn-secondary offline-retry-btn"
            type="button"
            onClick={() => void handleRetryConnection()}
            disabled={retryingConnection}
          >
            {retryingConnection ? 'جارٍ إعادة المحاولة...' : 'إعادة المحاولة'}
          </button>
        </div>
      ) : null}

      {!isAppInstalled ? (
        <div className="floating-install-wrap" aria-live="polite">
          <button
            className="floating-install-btn"
            type="button"
            onClick={() => void handleInstallApp()}
            disabled={installing}
          >
            <i className="fa-solid fa-download" aria-hidden="true" />
            <span>{installing ? 'جارٍ التحضير...' : 'تثبيت التطبيق'}</span>
          </button>
          {installHint ? <p className="floating-install-hint">{installHint}</p> : null}
        </div>
      ) : null}

      <HeroCard
        activeStudent={activeStudent}
        currentScreen={currentScreen}
        studentId={studentId}
        phoneNumber={phoneNumber}
        rememberMe={rememberMe}
        error={error}
        isLoading={isLoading}
        onStudentIdChange={setStudentId}
        onPhoneNumberChange={setPhoneNumber}
        onRememberMeChange={handleRememberMeChange}
        onLogin={handleLogin}
        onNavigate={openScreen}
        onLogout={handleLogout}
        onLogoTap={handleLogoTap}
      />

      {showWelcomeToast ? (
        <>
          <div className="welcome-float-backdrop" aria-hidden="true" />
          <div className="welcome-float-layer" role="status" aria-live="polite" aria-modal="true">
            <div className={`welcome-float-toast ${isWelcomeToastLeaving ? 'welcome-float-toast-leaving' : ''}`}>
              <span className="welcome-flower" aria-hidden="true">🌸</span>
              <i className="fa-solid fa-hand-sparkles" aria-hidden="true" />
              <span>أهلًا {getWelcomeDisplayName(activeStudent?.fullName)}، نورت نظام تسجيل الحضور.</span>
              <span className="welcome-flower" aria-hidden="true">🌸</span>
            </div>
          </div>
        </>
      ) : null}

      {showPageTransitionLoader ? (
        <LoadingScreen
          compact
          title={transitionLoadingTitle}
          subtitle="جاري تحميل البيانات بسرعة وتحديث الواجهة"
        />
      ) : null}

      {activeStudent && !showPageTransitionLoader && currentScreen === 'الرئيسية' ? (
        <StudentDashboardPage onOpenScreen={openScreen} />
      ) : null}

      {activeStudent && !showPageTransitionLoader && currentScreen === 'تسجيل الحضور الأسبوعي' ? (
        <WeeklyAttendancePage
          weeklyLoading={weeklyLoading}
          weeklyWindow={weeklyWindow}
          openDays={openDays}
          selectedDays={selectedDays}
          dayRouteMap={dayRouteMap}
          dayGenderMap={dayGenderMap}
          routeOptions={routeOptions}
          studentRouteCode={activeStudent?.routeCode || ''}
          mixedRouteCodes={mixedRouteCodes}
          studentRouteIsMixed={studentRouteIsMixed}
          weeklyGender={weeklyGender}
          weeklyDone={weeklySubmitted}
          isWeeklyClosed={isWeeklyClosed}
          weeklySubmitting={weeklySubmitting}
          weeklyMessage={weeklyMessage}
          weeklyError={weeklyError}
          onDismissWeeklyMessage={handleDismissWeeklyMessage}
          onDismissWeeklyError={handleDismissWeeklyError}
          onToggleDay={toggleDay}
          onRouteChange={handleDayRouteChange}
          onDayGenderChange={handleDayGenderChange}
          onWeeklyGenderChange={handleWeeklyGenderChange}
          onSubmit={handleWeeklySubmit}
          onOpenDashboard={() => openScreen('الرئيسية')}
        />
      ) : null}

      {activeStudent && !showPageTransitionLoader && (currentScreen === 'حجز باص بدري' || currentScreen === 'حجز باص متأخر') ? (
        <BusBookingPage
          title={bookingTitle}
          bookingContextTitle={bookingContextTitle}
          bookingMovementDayLabel={bookingMovementDayLabel}
          bookingDate={bookingDate}
          bookingRoute={bookingRouteForToday}
          bookingAllowed={bookingAllowed}
          hasWeeklyAttendanceRecord={hasWeeklyAttendanceRecord}
          currentBooking={currentBooking}
          busLoading={busLoading}
          busOptions={busOptions}
          selectedBusId={selectedBusId}
          bookingSubmitting={bookingSubmitting}
          bookingMessage={bookingMessage}
          bookingError={bookingError}
          onDismissBookingMessage={handleDismissBookingMessage}
          onDismissBookingError={handleDismissBookingError}
          onSelectBus={handleBusSelect}
          onSubmit={handleBookBus}
          onCancel={handleCancelBooking}
          onOpenWeeklyAttendance={() => openScreen('تسجيل الحضور الأسبوعي')}
          onOpenDashboard={() => openScreen('الرئيسية')}
        />
      ) : null}
    </main>
  );
}

export default HomePage;
