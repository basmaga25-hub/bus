import { useEffect, useMemo, useState } from 'react';
import LoadingScreen from '../components/LoadingScreen';
import {
  clearExternalReportToken,
  fetchExternalReportSession,
  fetchExternalReportSnapshot,
  loginExternalReport
} from '../services/externalReportService';

function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getBookingTypeLabel(type) {
  if (type === 'early') {
    return 'باص بدري';
  }

  if (type === 'late') {
    return 'باص متأخر';
  }

  return type || '-';
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return date.toLocaleString('ar-EG');
}

function getRouteDisplay(route) {
  const routeCode = String(route?.routeCode || '').trim();
  const routeName = String(route?.routeName || '').trim();
  if (routeCode && routeName) {
    return `${routeCode} - ${routeName}`;
  }

  return routeCode || routeName || '-';
}

function RouteNumbersTable({ routes }) {
  const [expandedRouteKey, setExpandedRouteKey] = useState('');

  if (!routes.length) {
    return (
      <article className="empty-state-card external-report-empty">
        <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-route" /></div>
        <h3>لا توجد أرقام خطوط متاحة</h3>
        <p>لا توجد بيانات حضور أسبوعي مرتبطة بالخطوط حاليًا.</p>
      </article>
    );
  }

  return (
    <div className="external-report-route-list">
      {routes.map((route) => {
        const isExpanded = expandedRouteKey === route.routeKey;

        return (
          <article className={`external-report-route-card ${isExpanded ? 'external-report-route-card-open' : ''}`} key={route.routeKey}>
            <button
              className="external-report-route-toggle"
              type="button"
              onClick={() => setExpandedRouteKey((current) => (current === route.routeKey ? '' : route.routeKey))}
              aria-expanded={isExpanded}
            >
              <span className="external-report-route-main">
                <strong>{getRouteDisplay(route)}</strong>
                <span>{route.dayNumbers?.length || 0} أيام مسجلة</span>
              </span>

              <span className="external-report-route-count" aria-label={`إجمالي الطلاب ${route.studentCount || 0}`}>
                <strong>{route.studentCount || 0}</strong>
                <span>طالب</span>
              </span>

              <i className={`fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
            </button>

            {isExpanded ? (
              <div className="external-report-route-details">
                <div className="external-report-day-list">
                  {(route.dayNumbers || []).slice(0, 7).map((item) => (
                    <span className="external-report-chip" key={`${route.routeKey}-${item.dayName}`}>
                      {item.dayName}: {item.count}
                    </span>
                  ))}
                  {!route.dayNumbers?.length ? <span className="hint-text">لا يوجد تفصيل أيام</span> : null}
                </div>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function BookingNumbersTable({ schedules }) {
  if (!schedules.length) {
    return (
      <article className="empty-state-card external-report-empty">
        <div className="empty-state-icon" aria-hidden="true"><i className="fa-solid fa-ticket" /></div>
        <h3>لا توجد حجوزات لهذا التاريخ</h3>
        <p>غيّر التاريخ أو حدّث التقرير عند توفر حجوزات جديدة.</p>
      </article>
    );
  }

  return (
    <div className="external-report-table-wrap">
      <table className="external-report-table">
        <thead>
          <tr>
            <th>النوع</th>
            <th>الباص</th>
            <th>الخط</th>
            <th>وقت التحرك</th>
            <th>الحجوزات</th>
            <th>المتاح</th>
          </tr>
        </thead>
        <tbody>
          {schedules.map((schedule) => (
            <tr key={schedule.scheduleId}>
              <td>{getBookingTypeLabel(schedule.bookingType)}</td>
              <td><strong>{schedule.busName || '-'}</strong></td>
              <td>{schedule.routeName || schedule.routeCode || '-'}</td>
              <td>{schedule.departureTime || '-'}</td>
              <td>
                <span className="external-report-number">{schedule.bookedCount || 0}</span>
                <span className="external-report-muted"> / {schedule.capacity || 0}</span>
              </td>
              <td>{schedule.availableSeats || 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExternalReportPage({ onBack }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotError, setSnapshotError] = useState('');
  const [serviceDate, setServiceDate] = useState(getTodayLocalDate);
  const [routeSearch, setRouteSearch] = useState('');
  const [activeReportTab, setActiveReportTab] = useState('weekly');
  const [activeBookingTab, setActiveBookingTab] = useState('early');

  const filteredRoutes = useMemo(() => {
    const routes = Array.isArray(snapshot?.routeNumbers) ? snapshot.routeNumbers : [];
    const query = routeSearch.trim().toLowerCase();
    if (!query) {
      return routes;
    }

    return routes.filter((route) => {
      const haystack = `${route.routeCode || ''} ${route.routeName || ''}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [routeSearch, snapshot]);

  const bookingSchedules = useMemo(
    () => (Array.isArray(snapshot?.bookingNumbers?.schedules) ? snapshot.bookingNumbers.schedules : []),
    [snapshot]
  );

  const earlyBookingSchedules = useMemo(
    () => bookingSchedules.filter((schedule) => schedule.bookingType === 'early'),
    [bookingSchedules]
  );

  const lateBookingSchedules = useMemo(
    () => bookingSchedules.filter((schedule) => schedule.bookingType === 'late'),
    [bookingSchedules]
  );

  const visibleBookingSchedules = activeBookingTab === 'early' ? earlyBookingSchedules : lateBookingSchedules;
  const visibleBookingLabel = activeBookingTab === 'early' ? 'باص بدري' : 'باص متأخر';

  async function loadSnapshot(nextServiceDate = serviceDate) {
    try {
      setSnapshotLoading(true);
      setSnapshotError('');
      const payload = await fetchExternalReportSnapshot({ serviceDate: nextServiceDate });
      setSnapshot(payload);
    } catch (_error) {
      setSnapshotError('تعذر تحميل التقرير الآن. تأكد من الاتصال أو سجّل الدخول مرة أخرى.');
    } finally {
      setSnapshotLoading(false);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError('');

    if (!username.trim() || !password.trim()) {
      setLoginError('اكتب اسم المستخدم وكلمة السر أولًا.');
      return;
    }

    try {
      setLoginLoading(true);
      const nextUser = await loginExternalReport({ username, password });
      setUser(nextUser);
      await loadSnapshot(serviceDate);
    } catch (_error) {
      setLoginError('اسم المستخدم أو كلمة السر غير صحيحة.');
    } finally {
      setLoginLoading(false);
    }
  }

  function handleLogout() {
    clearExternalReportToken();
    setUser(null);
    setSnapshot(null);
    setPassword('');
    setLoginError('');
    setSnapshotError('');
  }

  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      const restoredUser = await fetchExternalReportSession();
      if (!isMounted) {
        return;
      }

      setUser(restoredUser);
      setSessionLoading(false);
      if (restoredUser) {
        await loadSnapshot(serviceDate);
      }
    }

    void restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  if (sessionLoading) {
    return <LoadingScreen title="جارٍ تحميل صفحة التقرير..." subtitle="يتم التحقق من الجلسة" />;
  }

  if (!user) {
    return (
      <main className="app-shell external-report-shell">
        <section className="admin-page" aria-label="تسجيل دخول التقرير الخارجي">
          <div className="admin-card external-report-login-card">
            <img className="external-report-logo" src="/assets/Img/red-logo.png" alt="O-BUS" />
            <h2>تقرير الخطوط والحجوزات</h2>
            <p className="hint-text">صفحة خارجية محمية لعرض الأرقام بشكل مختصر وواضح.</p>

            <form className="student-login" onSubmit={handleLogin}>
              <label className="field-label" htmlFor="external-report-username">
                <i className="fa-solid fa-user" aria-hidden="true" /> اسم المستخدم
              </label>
              <input
                id="external-report-username"
                className="field-input"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="username"
              />

              <label className="field-label" htmlFor="external-report-password">
                <i className="fa-solid fa-lock" aria-hidden="true" /> كلمة السر
              </label>
              <input
                id="external-report-password"
                className="field-input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="********"
              />

              {loginError ? <p className="form-error">{loginError}</p> : null}

              <div className="hero-actions">
                <button className="btn btn-primary" type="submit" disabled={loginLoading}>
                  {loginLoading ? 'جارٍ الدخول...' : 'دخول التقرير'}
                </button>
                <button className="btn btn-secondary" type="button" onClick={onBack}>
                  الرجوع للموقع
                </button>
              </div>
            </form>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell external-report-shell" aria-label="تقرير الخطوط والحجوزات">
      <header className="external-report-header">
        <div className="external-report-brand">
          <img src="/assets/Img/red-logo.png" alt="O-BUS" />
          <div>
            <h1>تقرير الخطوط والحجوزات</h1>
            <p>آخر تحديث: {formatDateTime(snapshot?.generatedAt)}</p>
          </div>
        </div>

        <div className="external-report-actions">
          <button className="btn btn-secondary" type="button" onClick={() => loadSnapshot(serviceDate)} disabled={snapshotLoading}>
            <i className="fa-solid fa-rotate" aria-hidden="true" /> تحديث
          </button>
          <button className="btn btn-secondary" type="button" onClick={onBack}>الموقع</button>
          <button className="btn btn-logout" type="button" onClick={handleLogout}>خروج</button>
        </div>
      </header>

      <section className="external-report-tabs" role="tablist" aria-label="أقسام التقرير">
        <button
          className={`external-report-tab ${activeReportTab === 'weekly' ? 'external-report-tab-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeReportTab === 'weekly'}
          onClick={() => setActiveReportTab('weekly')}
        >
          <i className="fa-solid fa-calendar-check" aria-hidden="true" />
          <span>الحضور الأسبوعي</span>
          <strong>{snapshot?.counts?.routeStudents || 0}</strong>
        </button>

        <button
          className={`external-report-tab ${activeReportTab === 'bookings' ? 'external-report-tab-active' : ''}`}
          type="button"
          role="tab"
          aria-selected={activeReportTab === 'bookings'}
          onClick={() => setActiveReportTab('bookings')}
        >
          <i className="fa-solid fa-ticket" aria-hidden="true" />
          <span>الحجوزات</span>
          <strong>{snapshot?.counts?.bookedSeats || 0}</strong>
        </button>
      </section>

      <section className="external-report-controls" aria-label="فلاتر التقرير">
        {activeReportTab === 'bookings' ? (
          <>
            <label className="field-label" htmlFor="external-report-date">
              <i className="fa-solid fa-calendar-day" aria-hidden="true" /> تاريخ الحجوزات
            </label>
            <input
              id="external-report-date"
              className="field-input"
              type="date"
              value={serviceDate}
              onChange={(event) => {
                const nextDate = event.target.value;
                setServiceDate(nextDate);
                void loadSnapshot(nextDate);
              }}
            />
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="external-report-route-search">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" /> بحث في الخطوط
            </label>
            <input
              id="external-report-route-search"
              className="field-input"
              type="search"
              value={routeSearch}
              onChange={(event) => setRouteSearch(event.target.value)}
              placeholder="ابحث باسم الخط أو الكود"
            />
          </>
        )}
      </section>

      {snapshotError ? <p className="form-error external-report-error">{snapshotError}</p> : null}

      <section className="external-report-kpis" aria-label="ملخص الأرقام">
        <article>
          <span>خطوط نشطة</span>
          <strong>{snapshot?.counts?.routes || 0}</strong>
        </article>
        <article>
          <span>أرقام الخطوط</span>
          <strong>{snapshot?.counts?.routeStudents || 0}</strong>
        </article>
        <article>
          <span>حجوزات اليوم</span>
          <strong>{snapshot?.counts?.bookedSeats || 0}</strong>
        </article>
        <article>
          <span>مقاعد متاحة</span>
          <strong>{snapshot?.counts?.availableSeats || 0}</strong>
        </article>
      </section>

      {snapshotLoading ? (
        <LoadingScreen compact title="جارٍ تحديث التقرير..." subtitle="يتم تجميع الأرقام الآن" />
      ) : (
        <section className="external-report-grid">
          {activeReportTab === 'weekly' ? (
            <article className="external-report-panel">
              <div className="external-report-panel-head">
                <h2>أرقام الحضور الأسبوعي</h2>
                <p>{filteredRoutes.length} خط ظاهر</p>
              </div>
              <RouteNumbersTable routes={filteredRoutes} />
            </article>
          ) : null}

          {activeReportTab === 'bookings' ? (
            <article className="external-report-panel">
              <div className="external-report-panel-head">
                <h2>أرقام الحجوزات</h2>
                <p>{visibleBookingSchedules.length} {visibleBookingLabel}</p>
              </div>

              <div className="external-report-subtabs" role="tablist" aria-label="أنواع الحجوزات">
                <button
                  className={`external-report-subtab ${activeBookingTab === 'early' ? 'external-report-subtab-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={activeBookingTab === 'early'}
                  onClick={() => setActiveBookingTab('early')}
                >
                  <i className="fa-solid fa-sun" aria-hidden="true" />
                  <span>باص بدري</span>
                  <strong>{earlyBookingSchedules.reduce((sum, item) => sum + Number(item.bookedCount || 0), 0)}</strong>
                </button>

                <button
                  className={`external-report-subtab ${activeBookingTab === 'late' ? 'external-report-subtab-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={activeBookingTab === 'late'}
                  onClick={() => setActiveBookingTab('late')}
                >
                  <i className="fa-solid fa-moon" aria-hidden="true" />
                  <span>باص متأخر</span>
                  <strong>{lateBookingSchedules.reduce((sum, item) => sum + Number(item.bookedCount || 0), 0)}</strong>
                </button>
              </div>

              <BookingNumbersTable schedules={visibleBookingSchedules} />
            </article>
          ) : null}
        </section>
      )}
    </main>
  );
}

export default ExternalReportPage;
