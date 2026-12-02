// Excluded by default (`**/__tests__/**`): must not appear in the graph.
import { total } from '../index';
import { startServer } from '@mono/server';

export const sample = total([1, 2, 3]);
export const server = startServer;
