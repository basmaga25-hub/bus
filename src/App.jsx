import { Suspense, lazy, useEffect, useState } from 'react';
import LoadingScreen from './components/LoadingScreen';

const HomePage = lazy(() => import('./pages/HomePage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const SupervisorScannerPage = lazy(() => import('./pages/SupervisorScannerPage'));
const ExternalReportPage = lazy(() => import('./pages/ExternalReportPage'));

function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    function handlePopState() {
      setPath(window.location.pathname);
    }

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  function navigate(nextPath) {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPath(nextPath);
    }
  }

  if (path === '/admin') {
    return (
      <Suspense fallback={<LoadingScreen title="جارٍ تحميل لوحة الأدمن..." subtitle="جاري تجهيز الأدوات والبيانات" />}>
        <AdminPage onBackToStudent={() => navigate('/')} />
      </Suspense>
    );
  }

  if (path === '/supervisor') {
    return (
      <Suspense fallback={<LoadingScreen title="جارٍ تحميل بوابة المشرفين..." subtitle="يتم تجهيز الكاميرا والبيانات" />}>
        <SupervisorScannerPage onBack={() => navigate('/')} />
      </Suspense>
    );
  }

  if (path === '/external-report') {
    return (
      <Suspense fallback={<LoadingScreen title="جارٍ تحميل التقرير الخارجي..." subtitle="يتم تجهيز الأرقام" />}>
        <ExternalReportPage onBack={() => navigate('/')} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<LoadingScreen title="جارٍ تحميل الصفحة..." subtitle="لحظات ونفتحلك الخدمة" />}>
      <HomePage onOpenAdmin={() => navigate('/admin')} />
    </Suspense>
  );
}

export default App;
