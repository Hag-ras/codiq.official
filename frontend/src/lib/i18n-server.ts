import { cookies, headers } from 'next/headers';
import { isLang, LANG_COOKIE, translate, type Lang, type T } from './i18n';

export async function getLang(): Promise<Lang> {
  // Set by the middleware for addresses that have their own language, such as /ar
  const forced = (await headers()).get('x-lang');
  if (isLang(forced)) return forced;
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : 'en';
}
export async function getT(): Promise<T> {
  const lang = await getLang();
  return (key, vars) => translate(lang, key, vars);
}
