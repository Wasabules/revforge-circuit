import { defineConfig } from '@playwright/test';

// La fumée du showroom, muette et sans écran, sur le port 4190 : elle essaie la version construite (npm run build).
const PORT = process.env.REVFORGE_CIRCUIT_PORT ?? '4190';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    viewport: { width: 1280, height: 800 },
    locale: 'fr-FR',
    launchOptions: { args: ['--mute-audio', '--enable-unsafe-swiftshader', '--use-angle=gl', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: { command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: true },
});
