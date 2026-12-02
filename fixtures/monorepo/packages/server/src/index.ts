import { total } from '@mono/core';
import { routes } from './routes';

export function startServer(): number {
  return total(routes.map((r) => r.length));
}
