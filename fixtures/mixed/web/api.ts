import { API_URL } from '../shared/config';

export interface Order {
  id: number;
  createdAt: string;
}

export async function fetchOrders(): Promise<Order[]> {
  const response = await fetch(`${API_URL}/orders`);
  return (await response.json()) as Order[];
}
