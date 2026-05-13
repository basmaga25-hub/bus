function AdminLoginPage({
  adminEmail,
  adminPassword,
  adminLoading,
  adminError,
  onEmailChange,
  onPasswordChange,
  onSubmit,
  onBack
}) {
  return (
    <section className="admin-page" aria-label="تسجيل دخول الأدمن">
      <div className="admin-card">
        <h2>تسجيل دخول الأدمن</h2>
        <p className="hint-text">استخدم بريد الأدمن وكلمة المرور للدخول إلى لوحة الإدارة.</p>

        <form className="student-login" onSubmit={onSubmit}>
          <label className="field-label" htmlFor="admin-email">
            <i className="fa-solid fa-envelope" aria-hidden="true" /> البريد الإلكتروني
          </label>
          <input
            id="admin-email"
            className="field-input"
            type="email"
            value={adminEmail}
            onChange={(event) => onEmailChange(event.target.value)}
            placeholder="admin@example.com"
          />

          <label className="field-label" htmlFor="admin-password">
            <i className="fa-solid fa-lock" aria-hidden="true" /> كلمة المرور
          </label>
          <input
            id="admin-password"
            className="field-input"
            type="password"
            value={adminPassword}
            onChange={(event) => onPasswordChange(event.target.value)}
            placeholder="********"
          />

          {adminError ? <p className="form-error">{adminError}</p> : null}

          <div className="hero-actions">
            <button className="btn btn-primary" type="submit" disabled={adminLoading}>
              {adminLoading ? 'جارٍ تسجيل الدخول...' : 'دخول الأدمن'}
            </button>
            <button className="btn btn-secondary" type="button" onClick={onBack}>
              الرجوع للصفحة الرئيسية
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

export default AdminLoginPage;