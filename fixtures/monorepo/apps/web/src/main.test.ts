// Excluded by default (`**/*.test.*`).
import { app } from './main';
import { total } from '@mono/core';

export const checked = [app, total([1])];
