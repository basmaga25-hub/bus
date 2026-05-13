const WEEKDAY_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function parseDate(dateValue) {
  if (!dateValue) {
    return null;
  }

  if (typeof dateValue?.toDate === 'function') {
    const fromTimestamp = dateValue.toDate();
    return Number.isNaN(fromTimestamp.getTime()) ? null : fromTimestamp;
  }

  // Parse YYYY-MM-DD as a local date to avoid timezone day shift issues.
  const localDateMatch = String(dateValue).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (localDateMatch) {
    const [, yearStr, monthStr, dayStr] = localDateMatch;
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const day = Number(dayStr);
    const localDate = new Date(year, monthIndex, day, 12, 0, 0, 0);
    return Number.isNaN(localDate.getTime()) ? null : localDate;
  }

  const parsed = new Date(dateValue);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildDateTime(baseDate, offsetDays, timeValue) {
  if (!timeValue) {
    return null;
  }

  const [hoursStr, minutesStr] = String(timeValue).split(':');
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);

  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return null;
  }

  const date = new Date(baseDate);
  date.setDate(date.getDate() + Number(offsetDays || 0));
  date.setHours(hours, minutes, 0, 0);
  return date;
}

export function getArabicWeekday(serviceDate) {
  const dateObj = parseDate(serviceDate);
  if (!dateObj) {
    return null;
  }

  return WEEKDAY_AR[dateObj.getDay()];
}

export function scheduleAppliesToDate(schedule, serviceDate) {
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

  const current = String(serviceDate);
  const validFrom = String(schedule.validFrom || '');
  const validTo = String(schedule.validTo || '');

  if (validFrom && current < validFrom) {
    return false;
  }

  if (validTo && current > validTo) {
    return false;
  }

  return true;
}

export function buildBookingWindow(schedule, serviceDate) {
  if (!schedule || !serviceDate) {
    return { startAt: null, endAt: null };
  }

  const legacyStart = parseDate(schedule.bookingStartAt);
  const legacyEnd = parseDate(schedule.bookingEndAt);
  if (legacyStart && legacyEnd) {
    return { startAt: legacyStart, endAt: legacyEnd };
  }

  const serviceDateObj = parseDate(serviceDate);
  if (!serviceDateObj) {
    return { startAt: null, endAt: null };
  }

  const startAt = buildDateTime(serviceDateObj, schedule.bookingStartOffsetDays, schedule.bookingStartTime);
  const endAt = buildDateTime(serviceDateObj, schedule.bookingEndOffsetDays, schedule.bookingEndTime);

  if (startAt && endAt && endAt <= startAt) {
    // Support windows that pass midnight, e.g. 22:00 -> 02:00.
    endAt.setDate(endAt.getDate() + 1);
  }

  return { startAt, endAt };
}

export function isBookingOpenNow(schedule, serviceDate, now = new Date()) {
  const { startAt, endAt } = buildBookingWindow(schedule, serviceDate);

  if (!startAt || !endAt) {
    return true;
  }

  return now >= startAt && now <= endAt;
}

export function isBookingVisibleNow(schedule, serviceDate, now = new Date()) {
  const { endAt } = buildBookingWindow(schedule, serviceDate);

  if (!endAt) {
    return true;
  }

  // Keep schedule visible before opening so students can still see upcoming buses.
  return now <= endAt;
}

export function isBookingWindowPassed(schedule, serviceDate, now = new Date()) {
  const { endAt } = buildBookingWindow(schedule, serviceDate);

  if (!endAt) {
    return false;
  }

  return now > endAt;
}
