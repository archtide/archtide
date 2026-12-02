import { averageStat } from '../services/statsService';
// Violates `forbid: ui -> db`.
import { rawStats } from '../db/statsRepo';

export function Dashboard(): string {
  return `${averageStat()} over ${rawStats().length} samples`;
}
