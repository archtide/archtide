import { appConfig } from '../config';

export function track(event: string): void {
  if (appConfig.analytics) console.log('track', event);
}
