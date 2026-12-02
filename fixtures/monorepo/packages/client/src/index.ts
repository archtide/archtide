import { total } from '@mono/core';
import { startServer } from '@mono/server';
import { createElement } from 'react';

export function render(): unknown {
  return createElement('p', null, String(total([startServer()])));
}
