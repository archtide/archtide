import { findCycles } from '../analysis/index.js';
import type { ModuleGraph, Violation } from '../types.js';

/** A shields.io endpoint badge (https://shields.io/badges/endpoint-badge, schema v1). */
export interface Badge {
  schemaVersion: 1;
  label: string;
  message: string;
  color: string;
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Renders the "architecture" badge for `graph`: `clean` (brightgreen), `N violation(s)` (red)
 * or `N cycle(s)` (yellow). Violations win over cycles. Pure and deterministic.
 */
export function renderBadge(graph: ModuleGraph, violations: Violation[]): Badge {
  const label = 'architecture';
  if (violations.length > 0) {
    return {
      schemaVersion: 1,
      label,
      message: plural(violations.length, 'violation'),
      color: 'red',
    };
  }
  const cycles = findCycles(graph).length;
  if (cycles > 0) {
    return { schemaVersion: 1, label, message: plural(cycles, 'cycle'), color: 'yellow' };
  }
  return { schemaVersion: 1, label, message: 'clean', color: 'brightgreen' };
}
