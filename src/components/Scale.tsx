import { useI18n } from '../i18n/index.tsx';
import { range } from '../lib/format.ts';

const LEVELS = [1, 2, 3, 4, 5];

/** Five flames: solid up to the lower value, tinted up to the upper value of a range. */
export function Flames({ min, max }: { min: number; max: number }) {
  const { t } = useI18n();
  return (
    <span className="flames" role="img" aria-label={t.exercise.intensityOf(range(min, max))} title={t.exercise.intensityOf(range(min, max))}>
      {LEVELS.map((level) => (
        <svg key={level} viewBox="0 0 24 24" data-state={level <= min ? 'on' : level <= max ? 'range' : 'off'}>
          <path d="M12.6 2c.5 3.600-1.300 5.400-3.100 7.400C7.700 11.300 6 13.200 6 16a6 6 0 0 0 12 0c0-2.300-1-4.300-2.400-5.900-.2 1.500-.9 2.500-1.900 3.100.6-3.900.4-8.200-1.100-11.200z" />
        </svg>
      ))}
    </span>
  );
}

export function Complexity({ level }: { level: number }) {
  const { t } = useI18n();
  return (
    <span className="complexity" role="img" aria-label={t.exercise.complexityOf(level)} title={t.exercise.complexityOf(level)}>
      {LEVELS.map((step) => (
        <i key={step} data-on={step <= level} />
      ))}
    </span>
  );
}
