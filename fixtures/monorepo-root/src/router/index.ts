import { normalize } from '../utils/url';

export function route(path: string): string {
  return normalize(path);
}
