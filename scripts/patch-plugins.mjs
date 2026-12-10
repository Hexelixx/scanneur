// Corrige le script Gradle de @capacitor-community/camera-preview pour Capacitor 9 (AGP 9).
//
// Pourquoi : le code Java du plugin est compatible avec Capacitor 9, mais son build.gradle référence
// getDefaultProguardFile('proguard-android.txt'), que l'Android Gradle Plugin 9 refuse désormais
// (« no longer supported since it includes -dontoptimize »). Le plugin ne minifie rien
// (minifyEnabled false) : remplacer par 'proguard-android-optimize.txt' ne change pas le résultat.
//
// Le script est idempotent, et échoue si le fichier a changé (nouvelle version du plugin) pour
// qu'on revérifie la compatibilité au lieu de passer à côté.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const dir = dirname(require.resolve('@capacitor-community/camera-preview/package.json'));
const file = join(dir, 'android', 'build.gradle');
const OLD = "getDefaultProguardFile('proguard-android.txt')";
const NEW = "getDefaultProguardFile('proguard-android-optimize.txt')";

const src = readFileSync(file, 'utf8');
if (src.includes(NEW) && !src.includes(OLD)) {
  console.log('camera-preview : déjà corrigé');
} else if (src.includes(OLD)) {
  writeFileSync(file, src.replaceAll(OLD, NEW));
  console.log('camera-preview : build.gradle corrigé pour AGP 9');
} else {
  console.error(`camera-preview : ${file} ne contient pas la ligne attendue — revérifier la compatibilité du plugin.`);
  process.exit(1);
}
