import { useEffect, useState } from 'react';
import { playSidebarToggleSound } from '../utils/soundUtils';

const heroTypingPhrases = [
    'سجل دخولك وابدأ يومك',
    'حضورك الأسبوعي وحجزك في مكان واحد',
    'نظام أسرع وتجربة أوضح للطالب'
];

function HeroCard({
    activeStudent,
    currentScreen,
    studentId,
    phoneNumber,
    rememberMe,
    error,
    isLoading,
    onStudentIdChange,
    onPhoneNumberChange,
    onRememberMeChange,
    onLogin,
    onNavigate,
    onLogout,
    onLogoTap
}) {
    const [heroPhraseIndex, setHeroPhraseIndex] = useState(0);
    const [heroTypedText, setHeroTypedText] = useState('');
    const [isMobileNavbarCollapsed, setIsMobileNavbarCollapsed] = useState(false);
    const onlyDigits = (value) => {
        const raw = String(value || '');
        let normalized = '';

        for (const char of raw) {
            const code = char.charCodeAt(0);
            if (code >= 48 && code <= 57) {
                normalized += char;
                continue;
            }

            if (code >= 0x0660 && code <= 0x0669) {
                normalized += String(code - 0x0660);
                continue;
            }

            if (code >= 0x06f0 && code <= 0x06f9) {
                normalized += String(code - 0x06f0);
            }
        }

        return normalized.replace(/\D/g, '');
    };

    useEffect(() => {
        if (activeStudent) {
            return undefined;
        }

        const phrase = heroTypingPhrases[heroPhraseIndex % heroTypingPhrases.length];
        let charIndex = 0;

        const typeTimer = setInterval(() => {
            charIndex += 1;
            setHeroTypedText(phrase.slice(0, charIndex));

            if (charIndex >= phrase.length) {
                clearInterval(typeTimer);
            }
        }, 45);

        const phraseTimer = setTimeout(() => {
            setHeroTypedText('');
            setHeroPhraseIndex((previous) => (previous + 1) % heroTypingPhrases.length);
        }, 2550);

        return () => {
            clearInterval(typeTimer);
            clearTimeout(phraseTimer);
        };
    }, [activeStudent, heroPhraseIndex]);

    if (activeStudent) {
        const tabs = [
            { key: 'الرئيسية', icon: 'fa-house', label: 'الرئيسية' },
            { key: 'تسجيل الحضور الأسبوعي', icon: 'fa-calendar-check', label: 'الحضور الأسبوعي' },
            { key: 'حجز باص بدري', icon: 'fa-sun', label: 'باص بدري' },
            { key: 'حجز باص متأخر', icon: 'fa-moon', label: 'باص متأخر' }
        ];

        return (
            <header className={`hero-navbar hero-navbar-enter ${isMobileNavbarCollapsed ? 'hero-navbar-collapsed-mobile' : ''}`} aria-label="شريط الطالب">
                <div className="hero-navbar-top">
                    <div className="hero-navbar-actions">
                        <button className="btn btn-logout" type="button" onClick={onLogout}>
                            تسجيل خروج
                        </button>
                    </div>

                    <div className="hero-navbar-brand">
                        <button className="logo-trigger" type="button" onClick={onLogoTap} aria-label="شعار O-BUS">
                            <img className="site-logo" src="/assets/Img/red-logo.png" alt="شعار O-BUS" />
                        </button>
                        <div className="hero-navbar-meta">
                            <strong>{activeStudent.fullName}</strong>
                            <span>{activeStudent.program} • {activeStudent.route}</span>
                        </div>
                    </div>
                </div>

                <nav className="hero-navbar-tabs" aria-label="تنقل الطالب">
                    {tabs.map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            className={`hero-navbar-tab ${currentScreen === tab.key ? 'active' : ''}`}
                            onClick={() => onNavigate(tab.key)}
                        >
                            <i className={`fa-solid ${tab.icon}`} aria-hidden="true" /> {tab.label}
                        </button>
                    ))}
                </nav>

                <button
                    className="hero-mobile-toggle"
                    type="button"
                    onClick={() => {
                        playSidebarToggleSound();
                        setIsMobileNavbarCollapsed((previous) => !previous);
                    }}
                    aria-label={isMobileNavbarCollapsed ? 'إظهار أزرار التنقل' : 'طي أزرار التنقل'}
                    aria-expanded={!isMobileNavbarCollapsed}
                >
                    <span className="hero-mobile-toggle-line" />
                    <span className="hero-mobile-toggle-knob">
                        <i className={`fa-solid ${isMobileNavbarCollapsed ? 'fa-angle-up' : 'fa-angle-down'}`} />
                    </span>
                </button>
            </header>
        );
    }

    return (
        <>
            <header className="hero-card">
                <div className="hero-top">
                    <div className="hero-brand-stack">
                        <div className="hero-logo-shell">
                            <button className="logo-trigger" type="button" onClick={onLogoTap} aria-label="شعار O-BUS">
                                <img className="site-logo" src="/assets/Img/red-logo.png" alt="شعار O-BUS" />
                            </button>
                        </div>
                        <p className="hero-top-subtitle">بوابة الطالب للحضور وحجز الباص</p>
                    </div>
                </div>

                <div className="hero-content">
                    <h1>نظام تسجيل الحضور</h1>
                    <p className="hero-typing" aria-live="polite">
                        {heroTypedText}
                        <span className="typing-caret" aria-hidden="true">|</span>
                    </p>
                    <div className="hero-info-divider" aria-hidden="true" />

                    <form className="student-login" onSubmit={onLogin}>
                        <label className="field-label" htmlFor="student-id">
                            <i className="fa-solid fa-id-card" aria-hidden="true" /> الرقم الجامعي
                        </label>
                        <input
                            id="student-id"
                            name="student-id"
                            className="field-input"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete="username"
                            value={studentId}
                            onChange={(event) => onStudentIdChange(onlyDigits(event.target.value))}
                            placeholder="قم بادخال رقم الجامعي - ID"
                        />

                        <label className="field-label" htmlFor="phone-number">
                            <i className="fa-solid fa-phone" aria-hidden="true" /> رقم الهاتف
                        </label>
                        <input
                            id="phone-number"
                            name="phone-number"
                            className="field-input"
                            type="tel"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete="tel"
                            value={phoneNumber}
                            onChange={(event) => onPhoneNumberChange(onlyDigits(event.target.value))}
                            placeholder="قم بادخال رقم الهاتف المسجل في النظام"
                        />

                        <div className="login-memory-row">
                            <label className="login-memory-check">
                                <input
                                    type="checkbox"
                                    checked={Boolean(rememberMe)}
                                    onChange={(event) => onRememberMeChange(event.target.checked)}
                                />
                                <span>تذكر بيانات الدخول على هذا الجهاز</span>
                            </label>
                        </div>

                        {error ? <p className="form-error">{error}</p> : null}

                        <div className="hero-actions">
                            <button className="btn btn-primary btn-feedback" type="submit" disabled={isLoading}>
                                {isLoading ? 'جارٍ التحميل...' : 'تسجيل الدخول'}
                            </button>
                        </div>
                    </form>

                    <div className="hero-login-road" aria-hidden="true">
                        <div className="loading-bus convoy-1">🚌</div>
                        <div className="loading-bus convoy-2">🚌</div>
                        <div className="loading-bus convoy-3">🚌</div>
                    </div>
                </div>
            </header>

            <div className="hero-support-wrap">
                <p className="hero-support-note">
                    إذا كانت هناك مشكلة تواجهك بالتسجيل
                    <a href="https://wa.me/201286354705" target="_blank" rel="noreferrer">
                        <i className="fa-brands fa-whatsapp" aria-hidden="true" /> التواصل مع الدعم
                    </a>
                </p>
            </div>
        </>
    );
}

export default HeroCard;