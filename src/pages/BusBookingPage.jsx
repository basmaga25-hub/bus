import { useEffect, useMemo, useState } from 'react';
import { buildBookingWindow } from '../utils/scheduleUtils';

function BusBookingPage({
  title,
  bookingContextTitle,
  bookingMovementDayLabel,
  bookingDate,
  bookingRoute,
  bookingAllowed,
  hasWeeklyAttendanceRecord,
  currentBooking,
  busLoading,
  busOptions,
  selectedBusId,
  bookingSubmitting,
  bookingMessage,
  bookingError,
  onDismissBookingMessage,
  onDismissBookingError,
  onSelectBus,
  onSubmit,
  onCancel,
  onOpenWeeklyAttendance,
  onOpenDashboard
}) {
  const bookedBusFallback = busOptions.find((bus) => String(bus.id) === String(currentBooking?.scheduleId || ''));
  const currentBookingBusName = currentBooking?.busName || bookedBusFallback?.busName || 'غير متاح';
  const currentBookingRoute = currentBooking?.scheduleRouteName || bookedBusFallback?.routeName || bookingRoute || 'غير متاح';
  const currentBookingDeparture = currentBooking?.departureTime || bookedBusFallback?.departureTime || 'غير متاح';
  const normalizedBookingError = String(bookingError || '');
  const isClosedByTimeState = /خارج وقت الحجز|مغلق/.test(normalizedBookingError);
  const hasNoBusesState = /لا توجد باصات/.test(normalizedBookingError);
  const needsWeeklyAttendanceState = /سج[ّ]?ل حضورك الأسبوعي|يجب تسجيل الحضور|غير مسجل ضمن أيام حضورك/.test(normalizedBookingError);
  const shouldShowClosedStateCard = !bookingAllowed && (isClosedByTimeState || hasNoBusesState || (hasWeeklyAttendanceRecord && !needsWeeklyAttendanceState));
  const shouldHideBookingDetails = busLoading || !bookingAllowed;
  const confirmDisabled = bookingSubmitting || !selectedBusId || !bookingAllowed || Boolean(currentBooking);
  const cancelDisabled = bookingSubmitting || !currentBooking;
  const confirmDisabledHint = bookingSubmitting
    ? 'جاري تنفيذ طلب الحجز الآن.'
    : !bookingAllowed
      ? 'الحجز غير متاح الآن لهذا النوع.'
      : currentBooking
        ? 'لديك حجز قائم بالفعل. قم بالإلغاء أولًا إذا أردت تغييره.'
        : !selectedBusId
          ? 'اختر باصًا أولًا لتأكيد الحجز.'
          : '';
  const cancelDisabledHint = bookingSubmitting
    ? 'جاري معالجة الطلب الحالي.'
    : !currentBooking
      ? 'لا يوجد حجز قائم لإلغائه.'
      : '';
  const bookingMessageVariantClass = /^ℹ️/.test(String(bookingMessage || ''))
    ? 'toast-info'
    : 'toast-success';
  const [nowMs, setNowMs] = useState(() => Date.now());

  const countdownSchedule = useMemo(() => {
    if (!Array.isArray(busOptions) || busOptions.length === 0 || !bookingDate) {
      return null;
    }

    const preferredSchedule = busOptions.find((bus) => String(bus.id) === String(selectedBusId || '')) || busOptions[0];
    if (!preferredSchedule) {
      return null;
    }

    const { endAt } = buildBookingWindow(preferredSchedule, bookingDate);
    if (!endAt || Number.isNaN(endAt.getTime())) {
      return null;
    }

    return endAt;
  }, [busOptions, bookingDate, selectedBusId]);

  useEffect(() => {
    if (!countdownSchedule) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [countdownSchedule]);

  const countdownState = useMemo(() => {
    if (!countdownSchedule) {
      return null;
    }

    const remainingMs = countdownSchedule.getTime() - nowMs;
    if (remainingMs <= 0) {
      return {
        className: 'booking-countdown booking-countdown-ended',
        label: '⛔ انتهى وقت الحجز لهذا النوع الآن.'
      };
    }

    const totalSeconds = Math.floor(remainingMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const timeLabel = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    const isWarning = remainingMs <= 30 * 60 * 1000;

    return {
      className: `booking-countdown ${isWarning ? 'booking-countdown-warning' : 'booking-countdown-active'}`,
      label: `⏳ متبقي على قفل الحجز: ${timeLabel}`
    };
  }, [countdownSchedule, nowMs]);

  function handleBusCardKeyDown(event, busId) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    onSelectBus(busId);
  }

  return (
    <section className="service-page" aria-label={title}>
      <div className="service-panel">
        {bookingAllowed && bookingContextTitle ? <h3 className="booking-context-title">{bookingContextTitle}</h3> : null}
        {countdownState ? (
          <p className={countdownState.className} role="status" aria-live="polite">
            {countdownState.label}
          </p>
        ) : null}

        <div className="toast-stack" aria-live="polite" aria-atomic="true" aria-relevant="additions text">
          {bookingMessage ? (
            <div className={`toast-message ${bookingMessageVariantClass}`} role="status" aria-live="polite">
              <span>{bookingMessage}</span>
              <button className="toast-close" type="button" onClick={onDismissBookingMessage} aria-label="إغلاق">×</button>
            </div>
          ) : null}

          {bookingError ? (
            <div className="toast-message toast-error" role="alert">
              <span>{bookingError}</span>
              <button className="toast-close" type="button" onClick={onDismissBookingError} aria-label="إغلاق">×</button>
            </div>
          ) : null}

          {hasWeeklyAttendanceRecord && !currentBooking ? (
            <div className="toast-message toast-info" role="status" aria-live="polite">
              <span>حضورك الأسبوعي محفوظ ويمكنك الحجز الآن.</span>
            </div>
          ) : null}
        </div>

        {bookingRoute ? <p className="hint-text">🛣️ خطك لليوم: {bookingRoute}</p> : null}

        {busLoading ? (
          <section className="student-skeleton student-skeleton-bus" aria-hidden="true">
            <div className="student-skeleton-line student-skeleton-line-lg" />
            <div className="student-skeleton-line student-skeleton-line-md" />
            <div className="student-skeleton-list">
              {Array.from({ length: 3 }).map((_, index) => (
                <div className="student-skeleton-card" key={`bus-skeleton-${index}`}>
                  <div className="student-skeleton-line student-skeleton-line-sm" />
                  <div className="student-skeleton-line student-skeleton-line-md" />
                </div>
              ))}
            </div>
            <div className="student-skeleton-grid">
              <div className="student-skeleton-button" />
              <div className="student-skeleton-button" />
            </div>
          </section>
        ) : null}

        {!busLoading && !bookingAllowed && shouldShowClosedStateCard ? (
          <article className="empty-state-card" role="status" aria-live="polite">
            <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-lock" /></div>
            <h3>الحجز مغلق الآن</h3>
            <p>لا يوجد باص متاح للحجز في هذا الوقت. جرّب مرة أخرى لاحقًا.</p>
            <button className="btn btn-secondary btn-feedback" type="button" onClick={onOpenDashboard}>
              العودة للرئيسية
            </button>
          </article>
        ) : null}

        {!busLoading && !bookingAllowed && !shouldShowClosedStateCard ? (
          <article className="empty-state-card" role="status" aria-live="polite">
            <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-calendar-xmark" /></div>
            <h3>الحجز غير متاح الآن</h3>
            <p>الحجز مقفول دلوقتي ياجميل، اول ما يفتح هنبلغك علي الواتساب</p>
            <button className="btn btn-primary btn-feedback" type="button" onClick={onOpenWeeklyAttendance}>
              اذهب لتسجيل الحضور
            </button>
          </article>
        ) : null}

        {!shouldHideBookingDetails ? (
          <>
            {currentBooking ? (
              <>
                <p className="hint-text">✅ لديك حجز قائم على هذا النوع اليوم. يمكنك إلغاءه ثم اختيار باص آخر.</p>
                <article className="admin-student-item">
                  <strong>تفاصيل حجزك الحالي</strong>
                  <p>الباص: {currentBookingBusName}</p>
                  {bookingMovementDayLabel ? <p>يوم التحرك: {bookingMovementDayLabel}</p> : null}
                  <p>الخط: {currentBookingRoute}</p>
                  <p>وقت التحرك: {currentBookingDeparture}</p>
                </article>
              </>
            ) : null}

            {!busLoading && bookingAllowed && !currentBooking && busOptions.length === 0 ? (
              <article className="empty-state-card" role="status" aria-live="polite">
                <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-bus-simple" /></div>
                <h3>لا توجد باصات متاحة حاليًا</h3>
                <p>غالبًا تم اكتمال المقاعد أو لا يوجد تشغيل لهذا اليوم على خطك.</p>
                <button className="btn btn-secondary btn-feedback" type="button" onClick={onOpenDashboard}>
                  العودة للرئيسية
                </button>
              </article>
            ) : null}

            {bookingAllowed && !currentBooking && busOptions.length > 0 ? (
              <div className="bus-list">
                {busOptions.map((bus) => {
                  const availableSeats = Math.max(0, Number(bus.capacity || 0) - Number(bus.bookedCount || 0));
                  const checked = selectedBusId === bus.id;
                  const movementPillClass = bookingMovementDayLabel?.includes('غد')
                    ? 'bus-movement-day-pill bus-movement-day-pill-tomorrow'
                    : 'bus-movement-day-pill bus-movement-day-pill-today';

                  return (
                    <label
                      className={`bus-card ${checked ? 'bus-card-active' : ''}`}
                      key={bus.id}
                      tabIndex={0}
                      role="radio"
                      aria-checked={checked}
                      aria-label={`اختيار ${bus.busName || 'باص بدون اسم'} ${bus.departureTime || ''}`.trim()}
                      onKeyDown={(event) => handleBusCardKeyDown(event, bus.id)}
                    >
                      <input
                        type="radio"
                        name="selected-bus"
                        checked={checked}
                        onChange={() => onSelectBus(bus.id)}
                      />
                      <div>
                        <h3 className="bus-card-title">
                          <span>🚌 {bus.busName || 'باص بدون اسم'}</span>
                          {bookingMovementDayLabel ? <span className={movementPillClass}>{bookingMovementDayLabel}</span> : null}
                        </h3>
                        <p>التحرك: {bus.departureTime || 'غير محدد'} | الخط: {bus.routeName || 'غير محدد'}</p>
                        <p>المقاعد المتاحة: {availableSeats}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : null}

            <div className="hero-actions booking-actions">
              <button
                className="btn btn-primary btn-feedback"
                type="button"
                onClick={onSubmit}
                disabled={confirmDisabled}
                title={confirmDisabledHint || undefined}
              >
                {bookingSubmitting ? 'جارٍ تأكيد الحجز...' : 'تأكيد الحجز'}
              </button>

              <button
                className="btn btn-logout btn-feedback"
                type="button"
                onClick={onCancel}
                disabled={cancelDisabled}
                title={cancelDisabledHint || undefined}
              >
                {bookingSubmitting ? 'جارٍ الإلغاء...' : 'إلغاء الحجز'}
              </button>
            </div>
          </>
        ) : null}

      </div>
    </section>
  );
}

export default BusBookingPage;