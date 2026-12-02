// `clsx` is a bare package import: it must be dropped (not an edge, not unresolved).
import { clsx } from 'clsx';
import { formatMoney } from '../utils/format';

export function Button(label: string): string {
  return `<button class="${clsx('btn')}">${label} ${formatMoney(0)}</button>`;
}
