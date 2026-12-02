import { formatDate } from '../shared/format';
import { fetchOrders } from './api';

export async function render(): Promise<string> {
  const orders = await fetchOrders();
  return orders.map((o) => `${o.id} ${formatDate(o.createdAt)}`).join('\n');
}
