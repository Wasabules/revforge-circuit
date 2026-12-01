import { defineConfig } from 'vitest/config';

// --expose-gc : l'essai qui mesure ce qu'alloue un pas de physique.
export default defineConfig({ test: { include: ['tests/*.test.ts'], testTimeout: 60000, execArgv: ['--expose-gc'] } });
