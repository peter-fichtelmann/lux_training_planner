import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Tag } from '../../shared/constants.ts';
import { useI18n } from '../i18n/index.tsx';
import { useData } from '../lib/data.tsx';
import { IconButton } from './Icon.tsx';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

interface NumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  label: string;
  id?: string;
}

/** Number input that lets people clear and retype; only valid numbers are passed on. */
export function NumberInput({ value, onChange, min, max, label, id }: NumberInputProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      id={id}
      className="number"
      inputMode="numeric"
      aria-label={label}
      value={text}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        const next = event.target.value.replace(/\D/g, '').slice(0, 3);
        setText(next);
        const number = Number(next);
        if (next !== '' && number >= min && number <= max) onChange(number);
      }}
      onBlur={() => {
        const number = text === '' ? value : Math.min(max, Math.max(min, Number(text)));
        setText(String(number));
        if (number !== value) onChange(number);
      }}
    />
  );
}

/** Number with − and + buttons, easy to hit with a thumb. */
export function Stepper({ step = 1, ...props }: NumberInputProps & { step?: number }) {
  const { t } = useI18n();
  const { value, onChange, min, max, label } = props;
  const move = (direction: 1 | -1) => {
    const next =
      direction === 1 ? (Math.floor(value / step) + 1) * step : (Math.ceil(value / step) - 1) * step;
    onChange(Math.min(max, Math.max(min, next)));
  };
  return (
    <span className="stepper">
      <IconButton icon="minus" label={t.decrease(label)} disabled={value <= min} onClick={() => move(-1)} />
      <NumberInput {...props} />
      <IconButton icon="plus" label={t.increase(label)} disabled={value >= max} onClick={() => move(1)} />
    </span>
  );
}

export function StepperRow(props: NumberInputProps & { step?: number }) {
  const id = useId();
  return (
    <div className="stepper-row">
      <label htmlFor={id}>{props.label}</label>
      <Stepper {...props} id={id} />
    </div>
  );
}

export function Chips<T extends string>({
  options,
  selected,
  onChange,
  label,
  text,
}: {
  options: readonly T[];
  selected: readonly T[];
  onChange: (selected: T[]) => void;
  label: string;
  text: (option: T) => string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((option) => {
        const on = selected.includes(option);
        return (
          <button
            key={option}
            type="button"
            className="chip"
            aria-pressed={on}
            onClick={() =>
              // Keeps the order of the options, independent of the order of clicks.
              onChange(options.filter((o) => (o === option ? !on : selected.includes(o))))
            }
          >
            {text(option)}
          </button>
        );
      })}
    </div>
  );
}

export function TagList({ tags, optional = [] }: { tags: readonly Tag[]; optional?: readonly Tag[] | undefined }) {
  const { t } = useI18n();
  const { tags: available, tagLabel } = useData();
  return (
    <span className="tag-list">
      {/* Old plans can still contain tags that were removed since. */}
      {tags.filter((tag) => available.includes(tag)).map((tag) => (
        <span key={tag} className="tag">
          {tagLabel(tag)}
        </span>
      ))}
      {optional.filter((tag) => available.includes(tag)).map((tag) => (
        <span key={tag} className="tag tag-optional" title={t.exercise.tagsOptional}>
          {tagLabel(tag)} ({t.exercise.optional})
        </span>
      ))}
    </span>
  );
}
