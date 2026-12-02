import { build } from 'esbuild';
import { app } from '../src/index';

export async function run(): Promise<void> {
  app('/');
  await build({ entryPoints: ['src/index.ts'] });
}
