import { db } from '../db/client';
import type { User } from '@/types';

export const usersRepo = {
  findById: (id: string): User | undefined => db.users.find((user) => user.id === id),
};
