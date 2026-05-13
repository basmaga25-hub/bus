function StudentDashboardPage({ onOpenScreen }) {
  return (
    <section className="stats-grid" aria-label="خدمات الطالب">
      <article className="stat-card action-card action-card--attendance">
        <span><i className="fa-solid fa-calendar-check" aria-hidden="true" /> الحضور الأسبوعي</span>
        <strong>تسجيل الحضور الأسبوعي</strong>
        <p>قم بتسجيل أيام حضورك خلال الأسبوع المتاح بكل سهولة، في خطوة واحدة فقط.</p>
        <button className="btn btn-primary btn-feedback" type="button" onClick={() => onOpenScreen('تسجيل الحضور الأسبوعي')}>
          تسجيل الحضور 📝
        </button>
      </article>

      <article className="stat-card action-card action-card--early">
        <span><i className="fa-solid fa-sun" aria-hidden="true" /> الحجز الصباحي</span>
        <strong>حجز باص بدري</strong>
        <ul className="action-card-list">
          <li>احجز مقعدك في باص بدري</li>
          <li>الحجز متاح لنفس اليوم من 8 صباحًا حتى 11 صباحًا</li>
          <li>موعد التحرك الساعة 1 مساءً</li>
        </ul>
        <button className="btn btn-primary btn-feedback" type="button" onClick={() => onOpenScreen('حجز باص بدري')}>
          احجز الآن 🌅
        </button>
      </article>

      <article className="stat-card action-card action-card--late">
        <span><i className="fa-solid fa-moon" aria-hidden="true" /> الحجز المسائي</span>
        <strong>حجز باص متأخر</strong>
        <ul className="action-card-list">
          <li>احجز مقعدك في باص متأخر</li>
          <li>الحجز متاح من 4 مساءً حتى 8 مساءً لليوم التالي</li>
          <li>أي أن الحجز يتم قبلها بيوم</li>
        </ul>
        <button className="btn btn-primary btn-feedback" type="button" onClick={() => onOpenScreen('حجز باص متأخر')}>
          احجز الآن 🌙
        </button>
      </article>
    </section>
  );
}

export default StudentDashboardPage;