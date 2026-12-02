import { app } from 'minihono';
import { route } from 'minihono/router';

export function handle(path: string): string {
  return app(route(path));
}
