import { materialLabel } from '../../shared/materials.ts';
import type { MaterialEntry } from '../../shared/schemas.ts';
import type { Messages } from '../i18n/de.ts';

/** "2 Volleyball", "1 Sticks pro Person" or "1 Hoopset pro 6 Personen" */
export const materialText = (m: MaterialEntry, lang: 'de' | 'en', t: Messages): string =>
  [m.qty, materialLabel(m.name, lang), ...(m.perPerson ? [t.exercise.perPersons(m.persons ?? 1)] : [])].join(' ');
