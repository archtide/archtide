import { COOKIE_PREFIX } from '../helper/constants';

export function cookieName(name: string): string {
  return `${COOKIE_PREFIX}${name}`;
}
