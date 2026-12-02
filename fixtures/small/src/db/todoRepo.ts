import { connection } from './connection';

export interface Todo {
  id: number;
  title: string;
}

export function findAllTodos(): Todo[] {
  return connection.rows as Todo[];
}
