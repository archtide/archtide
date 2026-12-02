// Nested folder: with depth 1 this file still belongs to module `services`.
import { formatMoney } from '../../utils/format';
import { getCurrentUser } from '../userService';

export function invoiceTitle(amount: number): string {
  return `${getCurrentUser()?.name ?? 'unknown'}: ${formatMoney(amount)}`;
}
