import { route } from './router/index';
import { setCookie } from './helper/cookie';

export function app(path: string): string {
  return setCookie(route(path));
}
