#!/usr/bin/env bash
# Construit le site publié (GitHub Pages) dans dist : le jeu à la racine, le showroom dans showroom.html, les licences de ce qui est embarqué.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
mv dist/index.html dist/showroom.html
cp dist/jeu.html dist/index.html
mkdir -p dist/licences
cp LICENSE dist/licences/revforge-circuit.txt
cp vendor/revforge/LICENSE dist/licences/revforge.txt
cp src/game/music/LICENSE dist/licences/musique.txt
cp node_modules/three/LICENSE dist/licences/three.txt
for police in big-shoulders-display inter-tight; do cp "node_modules/@fontsource/$police/LICENSE" "dist/licences/$police.txt"; done
