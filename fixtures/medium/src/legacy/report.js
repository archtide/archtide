// Plain JS using NodeNext-style `.js` specifiers that point at `.ts` sources.
import { formatMoney } from '../utils/format.js';
import { getCurrentUser } from '../services/userService.js';

export function buildReport(total) {
  return `${getCurrentUser()?.name ?? 'n/a'}: ${formatMoney(total)}`;
}
