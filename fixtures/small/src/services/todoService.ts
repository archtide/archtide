import { findAllTodos } from '../db/todoRepo';

export function listTodos(): string[] {
  return findAllTodos().map((todo) => todo.title);
}

export function countTodos(): number {
  return findAllTodos().length;
}
