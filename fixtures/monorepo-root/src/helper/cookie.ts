import { normalize } from '../utils/url';

export function setCookie(path: string): string {
  return `Set-Cookie: path=${normalize(path)}`;
}
