import { rawStats } from '../db/statsRepo';
// Closes the cycle ui -> services -> ui.
import { formatPercent } from '../ui/widgets';
import { log } from '../logging/logger';

export function averageStat(): string {
  const stats = rawStats();
  const average = stats.reduce((sum, value) => sum + value, 0) / stats.length;
  log(`average=${average}`);
  return formatPercent(average);
}
