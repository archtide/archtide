// Deliberate forbidden dependency: apps must go through @mono/client, not the server.
import { startServer } from '@mono/server';

export const admin = startServer();
