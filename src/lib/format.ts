import type { Language } from '../i18n/index.tsx';

const locale = (lang: Language) => (lang === 'de' ? 'de-DE' : 'en-GB');
const asUtc = (date: string) => new Date(`${date}T00:00:00Z`);

function format(date: string, lang: Language, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale(lang), { ...options, timeZone: 'UTC' }).format(asUtc(date));
}

/** Do., 8. Okt. 2026 */
export const formatDate = (date: string, lang: Language) =>
  format(date, lang, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Donnerstag, 8. Oktober */
export const formatDay = (date: string, lang: Language) =>
  format(date, lang, { weekday: 'long', day: 'numeric', month: 'long' });

/** Oktober 2026 */
export const formatMonth = (date: string, lang: Language) =>
  format(date, lang, { month: 'long', year: 'numeric' });

/** 1 = Monday … 7 = Sunday; 2024-01-01 was a Monday. */
export const weekdayName = (weekday: number, lang: Language, style: 'long' | 'short' = 'long') =>
  format(`2024-01-0${weekday}`, lang, { weekday: style });

export const formatTimestamp = (iso: string, lang: Language) =>
  new Intl.DateTimeFormat(locale(lang), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

export const formatNumber = (value: number, lang: Language) =>
  new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 1 }).format(value);

export const range = (min: number, max: number) => (min === max ? `${min}` : `${min}–${max}`);
