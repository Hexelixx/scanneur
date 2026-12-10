// Charge OpenCV.js (le même fichier que celui embarqué dans l'app) dans Node pour les tests.
import { createRequire } from 'node:module';
import type { CV } from '../../src/cv/algorithms';

let cached: Promise<CV> | null = null;

export function loadCv(): Promise<CV> {
  if (!cached) {
    cached = (async () => {
      const require = createRequire(import.meta.url);
      const mod = require('@techstark/opencv-js');
      if (mod && typeof mod.then === 'function') {
        // OpenCV 5 : le module exporté est une promesse qui se résout en l'objet `cv`.
        return await mod;
      }
      if (!mod.Mat) await new Promise<void>((r) => (mod.onRuntimeInitialized = r));
      return mod;
    })();
  }
  return cached;
}
