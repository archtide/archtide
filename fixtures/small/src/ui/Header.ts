import { countTodos } from '../services/todoService';

export function Header(): string {
  return `Todos (${countTodos()})`;
}
