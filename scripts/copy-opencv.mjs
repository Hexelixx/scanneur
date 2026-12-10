// Copie opencv.js (Apache-2.0) depuis node_modules vers public/opencv/ :
// le fichier est ainsi EMBARQUÉ dans l'APK (aucun CDN, fonctionne hors ligne).
import { copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const src = join(dirname(require.resolve('@techstark/opencv-js/package.json')), 'dist', 'opencv.js');
const destDir = new URL('../public/opencv/', import.meta.url);
mkdirSync(destDir, { recursive: true });
const dest = new URL('opencv.js', destDir);
if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) {
  copyFileSync(src, dest);
  console.log('opencv.js copié dans public/opencv/');
}
