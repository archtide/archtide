// Excluded by the default `**/*.test.*` pattern: these imports must NOT create edges
// (services -> ui would otherwise appear).
import { HomePage } from '@/pages/home';
import { formatMoney } from '../../utils/format';
import { invoiceTitle } from './invoice';

console.assert(invoiceTitle(1).includes(formatMoney(1)), String(HomePage));
