import { add } from './math';

export function total(values: number[]): number {
  return values.reduce(add, 0);
}
