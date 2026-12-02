import { Button } from '@/components';

export function SettingsPage(): string {
  return Button('Save');
}

// Dynamic import(): must count as an edge ui -> services.
export async function loadAnalytics(): Promise<void> {
  const analytics = await import('../services/analytics');
  analytics.track('settings_opened');
}
