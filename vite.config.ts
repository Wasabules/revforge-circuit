import { defineConfig } from 'vite';

// Le showroom et le jeu vivent à part du site de Revforge : chemins relatifs, pour être servis de n'importe quel dossier.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0, rolldownOptions: { input: ['index.html', 'plateau.html', 'jeu.html'] } },
  worker: { format: 'es' },
  // Pas 4190 : les navigateurs réservent ce port (sieve), et Firefox refuse de l'ouvrir.
  server: { port: 4195, strictPort: true },
  preview: { port: 4195, strictPort: true },
});
