// Every language must have every text, with the same shape.
import { translations } from '../src/i18n';

const shape = (v) => {
  if (Array.isArray(v)) return v.map(shape);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])]));
  return typeof v;
};

test.each(['si', 'ta'])('%s has the same texts as English', (lang) => {
  expect(shape(translations[lang])).toEqual(shape(translations.en));
});

test.each(['en', 'si', 'ta'])('%s has no empty or wrong old text', (lang) => {
  const walk = (v) => (typeof v === 'string' ? [v] : typeof v === 'function' ? [v(1, 2, 3)] : Object.values(v).flatMap(walk));
  walk(translations[lang]).forEach((text) => {
    expect(text.trim()).not.toBe('');
    expect(text).not.toMatch(/undefined|30%|Deduru|40\.0/);
  });
});
