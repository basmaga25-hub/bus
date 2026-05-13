import { Suspense, lazy, useEffect, useState } from 'react';
import LoadingScreen from '../components/LoadingScreen';
import { clearAdminToken, fetchAdminSession, loginAdminViaApi } from '../services/adminAuthService';

const AdminLoginPage = lazy(() => import('./AdminLoginPage'));
const AdminDashboardPage = lazy(() => import('./AdminDashboardPage'));

function AdminPage({ onBackToStudent }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function restoreAdminSession() {
      const admin = await fetchAdminSession();
      if (isMounted && admin) {
        setIsAuthenticated(true);
      }
    }

    void restoreAdminSession();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleAdminLogin(event) {
    event.preventDefault();
    setAdminError('');

    const email = adminEmail.trim();
    const password = adminPassword.trim();

    if (!email || !password) {
      setAdminError('اكتب البريد الإلكتروني وكلمة المرور أولاً.');
      return;
    }

    try {
      setAdminLoading(true);
      await loginAdminViaApi({ email, password });
      setIsAuthenticated(true);
    } catch (_error) {
      setAdminError('بيانات الأدمن غير صحيحة أو لا يوجد صلاحية دخول.');
    } finally {
      setAdminLoading(false);
    }
  }

  function handleAdminLogout() {
    clearAdminToken();

    setIsAuthenticated(false);
    setAdminEmail('');
    setAdminPassword('');
    setAdminError('');
    onBackToStudent();
  }

  if (!isAuthenticated) {
    return (
      <main className="app-shell">
        <Suspense fallback={<LoadingScreen compact title="جارٍ تحميل تسجيل دخول الأدمن..." subtitle="يتم تجهيز نموذج الدخول" />}>
          <AdminLoginPage
            adminEmail={adminEmail}
            adminPassword={adminPassword}
            adminLoading={adminLoading}
            adminError={adminError}
            onEmailChange={setAdminEmail}
            onPasswordChange={setAdminPassword}
            onSubmit={handleAdminLogin}
            onBack={onBackToStudent}
          />
        </Suspense>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <Suspense fallback={<LoadingScreen compact title="جارٍ تحميل لوحة الأدمن..." subtitle="يتم تجهيز الإحصائيات والإعدادات" />}>
        <AdminDashboardPage onBack={onBackToStudent} onLogout={handleAdminLogout} />
      </Suspense>
    </main>
  );
}

export default AdminPage;