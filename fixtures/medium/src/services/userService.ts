import { fetchUser } from '@/api/client';
import { usersRepo } from '../repositories/usersRepo';
import type { User } from '@/types';

export function getCurrentUser(): User | undefined {
  return usersRepo.findById('me') ?? fetchUser('me');
}
