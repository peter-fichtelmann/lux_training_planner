import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import type { Messages } from '../i18n/de.ts';

interface Step {
  text: keyof Messages['tutorial']['steps'];
  path: string;
  /** Feature to highlight; the first visible match counts. Without one the text is centred. */
  target?: string;
}

const STEPS: Step[] = [
  { text: 'welcome', path: '/', target: '.app-nav' },
  { text: 'calendar', path: '/', target: '.month-grid, .month-list' },
  { text: 'series', path: '/', target: '[data-tour="series"]' },
  { text: 'training', path: '/', target: '[data-tour="training"]' },
  { text: 'settings', path: '/planer', target: '.planner-settings' },
  { text: 'generate', path: '/planer', target: '[data-tour="generate"]' },
  { text: 'result', path: '/planer', target: '.planner-result' },
  { text: 'cards', path: '/uebungen', target: '.cards .card' },
  { text: 'newExercise', path: '/uebungen', target: '[data-tour="new-exercise"]' },
  { text: 'filters', path: '/uebungen', target: '.filters' },
  { text: 'end', path: '/uebungen', target: '[data-tour="tutorial"]' },
];

const GAP = 12;
const EDGE = 16;

interface Layout {
  /** Highlighted area, or null if there is nothing to point at. */
  spot: { top: number; left: number; width: number; height: number } | null;
  card: { top: number; left: number };
}

function findVisible(selector: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  return all.find((element) => element.getClientRects().length > 0) ?? null;
}

/** Places the text below the feature, above it, or at the bottom if the feature fills the screen. */
function layoutFor(target: HTMLElement | null, card: HTMLElement): Layout {
  const { innerWidth, innerHeight } = window;
  const { offsetWidth: width, offsetHeight: height } = card;
  if (!target)
    return { spot: null, card: { top: (innerHeight - height) / 2, left: (innerWidth - width) / 2 } };
  const rect = target.getBoundingClientRect();
  const top = Math.max(4, rect.top - 6);
  const left = Math.max(4, rect.left - 6);
  const bottom = Math.min(innerHeight - 4, rect.bottom + 6);
  const right = Math.min(innerWidth - 4, rect.right + 6);
  const cardTop =
    innerHeight - bottom >= height + GAP + EDGE
      ? bottom + GAP
      : top >= height + GAP + EDGE
        ? top - GAP - height
        : innerHeight - height - EDGE;
  return {
    spot: { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) },
    card: {
      top: Math.max(EDGE, cardTop),
      left: Math.max(EDGE, Math.min(left, innerWidth - width - EDGE)),
    },
  };
}

export function Tutorial({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    heading.current?.focus();
    if (pathname !== step.path) void navigate(step.path);
    // Only when the step changes: going elsewhere is not possible while the tour is open.
  }, [index]);

  // Follows the feature every frame, as pages load, scroll and change their layout.
  useEffect(() => {
    let frame = 0;
    let scrolled = false;
    const update = () => {
      const target = step.target ? findVisible(step.target) : null;
      if (target && !scrolled) {
        scrolled = true;
        const tall = target.offsetHeight > window.innerHeight / 2;
        target.scrollIntoView({ block: tall ? 'start' : 'center' });
      }
      if (card.current) {
        const next = layoutFor(target, card.current);
        setLayout((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  const text = t.tutorial.steps[step.text];
  return (
    <dialog
      ref={dialog}
      className="tour"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' && !last) setIndex(index + 1);
        if (event.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
      }}
    >
      <div className={layout?.spot ? 'tour-spot' : 'tour-shade'} style={layout?.spot ?? undefined} />
      <div ref={card} className="tour-card" style={layout?.card}>
        <p className="hint">{t.tutorial.progress(index + 1, STEPS.length)}</p>
        <h2 id="tour-title" ref={heading} tabIndex={-1}>
          {text.title}
        </h2>
        <div id="tour-text">
          <p>{text.text}</p>
          {'tabs' in text && (
            <dl className="tour-tabs">
              {text.tabs.map(([name, description]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="tour-actions">
          {!last && (
            <button type="button" className="text-button" onClick={onClose}>
              {t.tutorial.skip}
            </button>
          )}
          {index > 0 && (
            <button type="button" className="button" onClick={() => setIndex(index - 1)}>
              {t.tutorial.back}
            </button>
          )}
          <button type="button" className="button button-primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>
            {last ? t.tutorial.done : index === 0 ? t.tutorial.start : t.tutorial.next}
          </button>
        </div>
      </div>
    </dialog>
  );
}
