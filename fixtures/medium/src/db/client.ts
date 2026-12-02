import { appConfig } from '../config/index';

export const db = {
  url: appConfig.databaseUrl,
  users: [] as Array<{ id: string; name: string }>,
};
