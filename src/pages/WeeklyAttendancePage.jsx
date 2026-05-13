import { useEffect, useMemo, useState } from 'react';

function WeeklyAttendancePage({
  weeklyLoading,
  weeklyWindow,
  openDays,
  selectedDays,
  dayRouteMap,
  dayGenderMap,
  routeOptions,
  studentRouteCode,
  mixedRouteCodes,
  studentRouteIsMixed,
  weeklyGender,
  weeklyDone,
  isWeeklyClosed,
  weeklySubmitting,
  weeklyMessage,
  weeklyError,
  onDismissWeeklyMessage,
  onDismissWeeklyError,
  onToggleDay,
  onRouteChange,
  onDayGenderChange,
  onWeeklyGenderChange,
  onSubmit,
  onOpenDashboard
}) {
  const isLocked = isWeeklyClosed || !weeklyWindow?.weekKey;
  const normalizedMixedRouteCodes = Array.isArray(mixedRouteCodes) ? mixedRouteCodes.map((item) => String(item).trim()) : [];
  const normalizedStudentRouteCode = String(studentRouteCode || '').trim();
  const weeklySubmitDisabled = weeklySubmitting || isLocked;
  const weeklySubmitDisabledHint = weeklySubmitting
    ? 'جاري حفظ الحضور الآن.'
    : isLocked
      ? 'التسجيل الأسبوعي مغلق حاليًا ولا يمكن التعديل.'
      : '';
  const [nowMs, setNowMs] = useState(() => Date.now());

  const weeklyCountdownState = useMemo(() => {
    if (!weeklyWindow?.closesAt) {
      return null;
    }

    const closesAtMs = weeklyWindow.closesAt.getTime();
    if (Number.isNaN(closesAtMs)) {
      return null;
    }

    const remainingMs = closesAtMs - nowMs;
    if (remainingMs <= 0) {
      return {
        className: 'booking-countdown booking-countdown-ended',
        label: '⛔ انتهى وقت تسجيل الحضور.'
      };
    }

    const totalSeconds = Math.floor(remainingMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const isWarning = remainingMs <= 30 * 60 * 1000;

    return {
      className: `booking-countdown ${isWarning ? 'booking-countdown-warning' : 'booking-countdown-active'}`,
      label: `⏳ متبقي على قفل تسجيل الحضور: ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    };
  }, [weeklyWindow, nowMs]);
  const weeklyCloseAtLabel = weeklyWindow?.closesAt ? weeklyWindow.closesAt.toLocaleString('ar-EG') : '';

  useEffect(() => {
    if (!weeklyWindow?.closesAt) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [weeklyWindow]);

  return (
    <section className="service-page" aria-label="تسجيل الحضور الأسبوعي">
      <div className="service-panel">
        <div className="toast-stack" aria-live="polite" aria-atomic="true" aria-relevant="additions text">
          {weeklyMessage ? (
            <div className="toast-message toast-success" role="status" aria-live="polite">
              <span>{weeklyMessage}</span>
              <button className="toast-close" type="button" onClick={onDismissWeeklyMessage} aria-label="إغلاق">×</button>
            </div>
          ) : null}

          {weeklyError ? (
            <div className="toast-message toast-error" role="alert">
              <span>{weeklyError}</span>
              <button className="toast-close" type="button" onClick={onDismissWeeklyError} aria-label="إغلاق">×</button>
            </div>
          ) : null}
        </div>

        {weeklyLoading ? (
          <section className="student-skeleton student-skeleton-weekly" aria-hidden="true">
            <div className="student-skeleton-line student-skeleton-line-lg" />
            <div className="student-skeleton-line student-skeleton-line-md" />

            <div className="student-skeleton-grid">
              <div className="student-skeleton-card">
                <div className="student-skeleton-line student-skeleton-line-sm" />
              </div>
              <div className="student-skeleton-card">
                <div className="student-skeleton-line student-skeleton-line-sm" />
              </div>
            </div>

            <div className="student-skeleton-list">
              {Array.from({ length: 4 }).map((_, index) => (
                <div className="student-skeleton-card" key={`weekly-skeleton-${index}`}>
                  <div className="student-skeleton-line student-skeleton-line-sm" />
                  <div className="student-skeleton-line student-skeleton-line-md" />
                </div>
              ))}
            </div>

            <div className="student-skeleton-button" />
          </section>
        ) : null}

        {!weeklyLoading && !weeklyWindow ? (
          <article className="empty-state-card" role="status" aria-live="polite">
            <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-calendar-days" /></div>
            <h3>لا يوجد تسجيل مفتوح الآن</h3>
            <p>الإدارة لم تفتح أسبوع حضور حاليًا، تقدر ترجع للرئيسية وتتابع لاحقًا.</p>
            <button className="btn btn-secondary btn-feedback" type="button" onClick={onOpenDashboard}>
              اذهب للرئيسية
            </button>
          </article>
        ) : null}

        {weeklyWindow ? (
          <>
            <section className="weekly-status-summary" aria-label="ملخص حالة التسجيل الأسبوعي">
              <div className="weekly-status-summary-top">
                <p className={`weekly-status-pill ${isWeeklyClosed ? 'weekly-status-pill-locked' : weeklyDone ? 'weekly-status-pill-saved' : 'weekly-status-pill-open'}`}>
                  {isWeeklyClosed
                    ? 'التسجيل مغلق الآن'
                    : weeklyDone
                      ? 'حضورك الأسبوعي محفوظ ويمكنك تعديله'
                      : 'التسجيل الأسبوعي متاح الآن'}
                </p>
                <p className="weekly-week-pill">📌 {weeklyWindow.weekLabel || weeklyWindow.weekKey || 'الأسبوع الحالي'}</p>
              </div>

              {weeklyCountdownState ? (
                <p
                  className={weeklyCountdownState.className}
                  role="status"
                  aria-live="polite"
                  title={weeklyCloseAtLabel ? `يغلق التسجيل في: ${weeklyCloseAtLabel}` : undefined}
                >
                  {weeklyCountdownState.label}
                </p>
              ) : null}

              {!weeklyCountdownState && weeklyWindow.closesAt ? (
                <p className="weekly-close-at-text">يغلق التسجيل في: {weeklyWindow.closesAt.toLocaleString('ar-EG')}</p>
              ) : null}
            </section>

            {studentRouteIsMixed ? (
              <div className="weekly-gender-box">
                <p className="field-label"><i className="fa-solid fa-venus-mars" aria-hidden="true" /> النوع على خطك الأساسي (إجباري)</p>
                <div className="days-grid">
                  <label className="day-pill">
                    <input
                      type="radio"
                      name="weekly-student-gender"
                      checked={weeklyGender === 'male'}
                      onChange={() => onWeeklyGenderChange('male')}
                      disabled={isLocked}
                    />
                    <span>شباب</span>
                  </label>
                  <label className="day-pill">
                    <input
                      type="radio"
                      name="weekly-student-gender"
                      checked={weeklyGender === 'female'}
                      onChange={() => onWeeklyGenderChange('female')}
                      disabled={isLocked}
                    />
                    <span>بنات</span>
                  </label>
                </div>
              </div>
            ) : null}

            <div className="weekly-days-list">
              {openDays.map((dayName) => {
                const isSelected = selectedDays.includes(dayName);
                const selectedRouteCode = String(dayRouteMap?.[dayName]?.routeCode || '').trim();
                const isMixedDayRoute = normalizedMixedRouteCodes.includes(selectedRouteCode);
                const isCustomRoute = Boolean(selectedRouteCode) && Boolean(normalizedStudentRouteCode) && selectedRouteCode !== normalizedStudentRouteCode;

                return (
                <article className={`weekly-day-row ${isSelected ? 'weekly-day-row-selected' : ''}`} key={dayName}>
                  <label className={`day-pill ${isSelected ? 'day-pill-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleDay(dayName)}
                      disabled={isLocked}
                    />
                    <span>{dayName}</span>
                  </label>

                  <select
                    className={`field-input weekly-day-route-select ${isCustomRoute ? 'weekly-day-route-select-custom' : 'weekly-day-route-select-default'}`}
                    value={dayRouteMap?.[dayName]?.routeCode || ''}
                    onChange={(event) => onRouteChange(dayName, event.target.value)}
                    disabled={isLocked || !isSelected}
                  >
                    <option value="">اختر خط الركوب</option>
                    {routeOptions.map((routeItem) => (
                      <option key={`${dayName}-${routeItem.routeCode}-${routeItem.route}`} value={routeItem.routeCode}>
                        {routeItem.route} ({routeItem.routeCode})
                      </option>
                    ))}
                  </select>

                  {isSelected && isMixedDayRoute && !studentRouteIsMixed ? (
                    <div className="weekly-day-gender-group">
                      <p className="hint-text">نوع الركوب على هذا الخط (إجباري)</p>
                      <div className="days-grid">
                        <label className="day-pill">
                          <input
                            type="radio"
                            name={`weekly-day-gender-${dayName}`}
                            checked={dayGenderMap?.[dayName] === 'male'}
                            onChange={() => onDayGenderChange(dayName, 'male')}
                            disabled={isLocked}
                          />
                          <span>شباب</span>
                        </label>
                        <label className="day-pill">
                          <input
                            type="radio"
                            name={`weekly-day-gender-${dayName}`}
                            checked={dayGenderMap?.[dayName] === 'female'}
                            onChange={() => onDayGenderChange(dayName, 'female')}
                            disabled={isLocked}
                          />
                          <span>بنات</span>
                        </label>
                      </div>
                    </div>
                  ) : null}
                </article>
                );
              })}
            </div>

            <button
              className="btn btn-primary btn-feedback"
              type="button"
              onClick={onSubmit}
              disabled={weeklySubmitDisabled}
              title={weeklySubmitDisabledHint || undefined}
            >
              {weeklySubmitting ? 'جارٍ الحفظ...' : weeklyDone ? 'حفظ تعديل الحضور' : 'تأكيد تسجيل الحضور'}
            </button>

          </>
        ) : null}

      </div>
    </section>
  );
}

export default WeeklyAttendancePage;