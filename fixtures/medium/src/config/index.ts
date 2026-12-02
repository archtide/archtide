import { readEnv } from '@/utils/env';

export const appConfig = {
  name: 'medium-fixture',
  apiUrl: readEnv('API_URL', 'http://localhost'),
  databaseUrl: readEnv('DATABASE_URL', 'sqlite://memory'),
  analytics: false,
};
