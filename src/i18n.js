// t('key', {n: 3}) -> text in the current user's language (falls back to English).
import BASE from './i18n-base.js';
import EXTRA from './i18n-extra.js';
import MORE, { ALIAS } from './i18n-more.js';

export const LANGS = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'gu', label: 'ગુજરાતી' },
];
export const STR = {};
for (const l of ['en', 'hi', 'gu']) {
  STR[l] = Object.assign({}, BASE[l], EXTRA[l], MORE[l]);
  for (const k in ALIAS) if (STR[l][k] === undefined) STR[l][k] = STR[l][ALIAS[k]];
}
// the prototype's role key was storeManager; the database uses "store"
for (const l of ['en', 'hi', 'gu']) STR[l].store_role = STR[l].storeManager;

let cur = 'en';
export function setLang(l) { cur = STR[l] ? l : 'en'; if (typeof document !== 'undefined') document.documentElement.lang = cur; }
export function getLang() { return cur; }
export function t(key, vars) {
  let s = STR[cur][key];
  if (s === undefined) s = STR.en[key];
  if (s === undefined) s = key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
export function roleLabel(role) { return t(role === 'store' ? 'storeManager' : role); }
