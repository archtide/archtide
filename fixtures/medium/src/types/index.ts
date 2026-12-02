// `../legacy/gone` does not exist: it must be reported as unresolved and must NOT create
// a types -> legacy edge.
import type { LegacyUser } from '../legacy/gone';

export interface User {
  id: string;
  name: string;
  legacy?: LegacyUser;
}
