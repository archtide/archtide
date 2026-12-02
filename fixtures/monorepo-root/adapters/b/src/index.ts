import { handle } from '@minihono/a';
import { setCookie } from 'minihono/cookie';

export function serve(path: string): string {
  return setCookie(handle(path));
}
