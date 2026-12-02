import { HomePage } from '@/pages/home';
import { SettingsPage } from '../pages/settings';
import { appConfig } from '@/config';
import type { User } from '@/types';

export function createApp(): { start: () => void } {
  const guest: User = { id: 'guest', name: 'Guest' };
  return {
    start: () => {
      console.log(appConfig.name, HomePage(guest), SettingsPage());
    },
  };
}
