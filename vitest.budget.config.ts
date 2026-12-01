import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['scripts/budget.ts'], testTimeout: 120000 } });
