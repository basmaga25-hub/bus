function LoadingScreen({
  title = 'جارٍ تحميل بيانات النقل...',
  subtitle = 'لحظات ونجهزلك كل الخدمات',
  compact = false
}) {
  const WrapperTag = compact ? 'section' : 'main';
  const wrapperClassName = compact
    ? 'loading-screen-shell loading-screen-shell-compact'
    : 'app-shell loading-screen-shell';

  return (
    <WrapperTag className={wrapperClassName} aria-busy="true" aria-live="polite">
      <section className={`loading-screen-card ${compact ? 'loading-screen-card-compact' : ''}`} aria-label="شاشة التحميل">
        <div className="loading-screen-head">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>

        <div className="loading-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>

        <div className="loading-road" aria-hidden="true">
          <div className="loading-road-shimmer" />
          <div className="loading-bus convoy-1">🚌</div>
          <div className="loading-bus convoy-2">🚌</div>
        </div>
      </section>
    </WrapperTag>
  );
}

export default LoadingScreen;