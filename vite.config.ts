import { defineConfig } from 'vite';

// Le showroom vit à part du site de Revforge : chemins relatifs, pour être servi de n'importe quel dossier.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, rolldownOptions: { input: ['index.html', 'plateau.html'] } },
  server: { port: 4190, strictPort: true },
  preview: { port: 4190, strictPort: true },
});
