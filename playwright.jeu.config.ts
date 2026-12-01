import { defineConfig } from '@playwright/test';

// La fumée du jeu, muette et sans écran, sous Chromium et Firefox, sur la version construite (npm run build) : npx playwright test -c playwright.jeu.config.ts
const PORT = process.env.REVFORGE_JEU_PORT ?? '4232';

export default defineConfig({
  testDir: 'tests/e2e-jeu',
  timeout: 240_000,
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}/`, viewport: { width: 1280, height: 720 }, locale: 'fr-FR' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--mute-audio', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } } },
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
        // En CI, sans carte graphique, Firefox n'a de WebGL que dans une fenêtre (sous un écran virtuel).
        headless: process.env.REVFORGE_FIREFOX_WINDOW !== '1',
        // Aucun son ne sort : le volume général de Firefox est à zéro.
        launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0', 'media.autoplay.default': 0, 'webgl.force-enabled': true } },
      },
    },
  ],
  webServer: { command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`, url: `http://127.0.0.1:${PORT}/jeu.html`, reuseExistingServer: true },
});
