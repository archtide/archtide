import { a } from './a';
import { a as again } from './a';
import { formatName } from '@/utils/format';
import { Button } from './ui';
import type { Shape } from './types';
import React from 'react';
import { readFileSync } from 'node:fs';
import './missing';
import { ghost } from '@/ghost';
import './styles.css';
export * from './b.js';

const c = require('./c');
const lazy = import('./lazy');

export const all = [a, again, formatName, Button, React, readFileSync, ghost, c, lazy];
export type { Shape };
