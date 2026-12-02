import { rawStats } from '../db/statsRepo';

export function averageStat(): number {
  const stats = rawStats();
  return stats.reduce((sum, value) => sum + value, 0) / stats.length;
}
