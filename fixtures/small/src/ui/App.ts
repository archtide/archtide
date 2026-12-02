import { Header } from './Header';
import { listTodos } from '../services/todoService';

export function App(): string {
  return `${Header()}\n${listTodos().join('\n')}`;
}
