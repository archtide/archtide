import { appConfig } from '@/config';
import type { User } from '@/types';

export function fetchUser(id: string): User {
  return { id, name: `${appConfig.apiUrl}/users/${id}` };
}
