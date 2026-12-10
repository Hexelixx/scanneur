// Usage : node scripts/version-from-tag.mjs v1.2.3
// Affiche « name=1.2.3 » et « code=10203 » (format $GITHUB_OUTPUT).
// Réutilise le même code que l'app (Node 24 exécute directement le TypeScript « effaçable »).
import { normalizeVersion, parseVersion, versionCode } from '../src/core/version.ts';

const tag = process.argv[2] ?? '';
if (!parseVersion(tag)) {
  console.error(`Tag invalide : « ${tag} » (attendu : v1.2.3)`);
  process.exit(1);
}
const v = parseVersion(tag);
if (v.minor > 99 || v.patch > 99) {
  console.error('minor et patch doivent rester ≤ 99 (calcul du versionCode)');
  process.exit(1);
}
console.log(`name=${normalizeVersion(tag)}`);
console.log(`code=${versionCode(tag)}`);
