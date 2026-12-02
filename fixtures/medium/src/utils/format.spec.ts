// Excluded by the default `**/*.spec.*` pattern: utils -> services must NOT appear.
import { track } from '@/services/analytics';
import { formatMoney } from './format';

track(formatMoney(1));
