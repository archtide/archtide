import { route } from '../router/index';
import { normalize } from '../utils/url';

export function client(base: string): (path: string) => string {
  return (path) => route(`${normalize(base)}${path}`);
}
