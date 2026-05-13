import { Component } from 'react';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    // Keep error logging for diagnostics in development.
    // eslint-disable-next-line no-console
    console.error('AppErrorBoundary caught an error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-shell">
          <section className="error-panel" aria-label="خطأ في التطبيق">
            <h2>حدث خطأ غير متوقع</h2>
            <p>حاول تحديث الصفحة أو العودة لاحقًا.</p>
            <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
              إعادة تحميل الصفحة
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

export default AppErrorBoundary;
