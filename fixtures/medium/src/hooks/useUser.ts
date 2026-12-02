import { getCurrentUser } from '@/services/userService';
import type { User } from '../types';

export function useUser(): User | undefined {
  return getCurrentUser();
}
