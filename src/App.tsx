import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Icon } from './components/Icon.tsx';
import { Tutorial } from './components/Tutorial.tsx';
import { useI18n } from './i18n/index.tsx';
import { api, ApiFailure, errorText, setSessionLostHandler } from './lib/api.ts';
import { DataProvider } from './lib/data.tsx';
import { readStored, writeStored } from './lib/storage.ts';
import { LoginPage } from './pages/LoginPage.tsx';

type Session = { state: 'loading' } | { state: 'out' } | { state: 'in'; name: string } | { state: 'failed'; error: unknown };

export function LanguageSwitch() {
  const { t, lang, toggle } = useI18n();
  return (
    <button type="button" className="text-button" lang={lang === 'de' ? 'en' : 'de'} onClick={toggle}>
      {t.otherLanguage}
    </button>
  );
}

export function App() {
  const { t } = useI18n();
  const [session, setSession] = useState<Session>({ state: 'loading' });

  // Opens by itself once per browser, afterwards only through the button.
  const [tutorial, setTutorial] = useState(() => readStored('tutorial') !== true);
  const closeTutorial = useCallback(() => {
    writeStored('tutorial', true);
    setTutorial(false);
  }, []);

  const check = useCallback(() => {
    setSession({ state: 'loading' });
    api.me().then(
      ({ name }) => setSession({ state: 'in', name }),
      (error) =>
        setSession(
          error instanceof ApiFailure && error.status === 401
            ? { state: 'out' }
            : { state: 'failed', error },
        ),
    );
  }, []);

  useEffect(() => {
    setSessionLostHandler(() => setSession({ state: 'out' }));
    check();
  }, [check]);

  if (session.state === 'loading') return <p className="page notice-page">{t.loading}</p>;
  if (session.state === 'failed')
    return (
      <div className="page notice-page">
        <p>{errorText(session.error, t)}</p>
        <button className="button" onClick={check}>
          {t.retry}
        </button>
      </div>
    );
  if (session.state === 'out') return <LoginPage onLogin={(name) => setSession({ state: 'in', name })} />;

  return (
    <DataProvider>
      <header className="app-header">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" />
          {t.appName}
        </Link>
        <nav className="app-nav">
          <NavLink to="/" end>
            <Icon name="calendar" /> {t.nav.calendar}
          </NavLink>
          <NavLink to="/planer">
            <Icon name="planner" /> {t.nav.planner}
          </NavLink>
          <NavLink to="/uebungen">
            <Icon name="cards" /> {t.nav.exercises}
          </NavLink>
        </nav>
        <div className="app-account">
          <button type="button" className="tutorial-button" data-tour="tutorial" aria-label={t.tutorial.button} title={t.tutorial.button} onClick={() => setTutorial(true)}>
            <Icon name="help" /> <span>{t.tutorial.button}</span>
          </button>
          <LanguageSwitch />
          <button
            type="button"
            className="text-button"
            title={t.login.loggedInAs(session.name)}
            onClick={() => api.logout().finally(() => setSession({ state: 'out' }))}
          >
            {t.login.logout}
          </button>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      {tutorial && <Tutorial onClose={closeTutorial} />}
    </DataProvider>
  );
}

export function NotFound() {
  const { t } = useI18n();
  return (
    <div className="page notice-page">
      <p>{t.notFound}</p>
      <Link className="button" to="/">
        {t.toCalendar}
      </Link>
    </div>
  );
}
