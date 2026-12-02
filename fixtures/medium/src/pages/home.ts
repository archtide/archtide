import { Button } from '../components/Button';
import { useUser } from '@/hooks/useUser';
import { formatDate } from '@/utils';

export function HomePage(fallback: { name: string }): string {
  const user = useUser() ?? fallback;
  return `${user.name} ${formatDate(new Date())} ${Button('Open')}`;
}
