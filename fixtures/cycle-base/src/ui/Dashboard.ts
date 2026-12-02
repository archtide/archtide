import { averageStat } from '../services/statsService';
import { legacyBanner } from '../legacy/oldStats';

export function Dashboard(): string {
  return `${legacyBanner()}: ${averageStat()}`;
}
