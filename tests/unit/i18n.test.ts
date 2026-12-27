import { expect, it } from 'vitest';
import { de } from '../../src/i18n/de.ts';
import { en } from '../../src/i18n/en.ts';

const paths = (value: object, prefix = ''): string[] =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' ? paths(child as object, `${prefix}${key}.`) : [`${prefix}${key}:${typeof child}`],
  );

it('has the same texts in both languages', () => {
  expect(paths(en).sort()).toEqual(paths(de).sort());
});
