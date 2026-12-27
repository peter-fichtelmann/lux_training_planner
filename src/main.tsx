import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { App, NotFound } from './App.tsx';
import { I18nProvider } from './i18n/index.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { ExercisesPage } from './pages/ExercisesPage.tsx';
import { PlannerPage } from './pages/PlannerPage.tsx';
import { TrainingPage } from './pages/TrainingPage.tsx';

const router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { path: '/', element: <CalendarPage /> },
      { path: '/planer', element: <PlannerPage /> },
      { path: '/uebungen', element: <ExercisesPage /> },
      { path: '/training/:key', element: <TrainingPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>
  </StrictMode>,
);
