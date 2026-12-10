# Scanneur

Application Android de numérisation de documents, **gratuite, sans publicité, 100 % hors ligne**.
Tes scans ne quittent jamais ton téléphone : la détection de la feuille, le redressement, les filtres
et la création du PDF se font entièrement sur l'appareil.

## Fonctionnalités

- **Caméra intégrée** plein écran : flash Auto / Activé / Désactivé / Lampe (seuls les modes pris en charge
  par le téléphone sont proposés, le dernier choix est retenu), toucher l'écran pour faire la mise au point.
- **Détection automatique de la feuille** (OpenCV, après la photo) puis **vérification des coins** :
  4 poignées à déplacer au doigt, avec une loupe ; « Image entière », « Réinitialiser la détection »,
  « Reprendre la photo ». Les quadrilatères croisés sont refusés.
- **Redressement de la perspective** et **filtres** : Original, Couleur améliorée, Gris, Noir et blanc
  « document » (fond blanc, texte net). Rotation de 90°.
- **Projets PDF multipages** : miniatures numérotées, réordonnancement par glisser-déposer,
  suppression avec « Annuler », toucher une page pour refaire son recadrage, son filtre ou sa rotation.
- **PDF rapide (1 page)** : caméra → coins → filtre → export. Enregistré comme projet, transformable
  en multipage avec « Ajouter une page ».
- **Export PDF** : Lettre US (par défaut), Légal US, A4, A5, A3, Tabloïd, Taille de l'image ;
  orientation automatique par page ; ~200 DPI, JPEG qualité 0,75 (fichier léger) ;
  « Partager » ou « Enregistrer » dans `Documents/Scanneur`.
- **Sauvegarde automatique** de chaque changement. Une photo en cours de vérification est retrouvée
  à la réouverture, même si Android a fermé l'app.
- **Mises à jour depuis GitHub** : vérification au démarrage (au plus une fois par 24 h, en silence si
  hors ligne), téléchargement et installation depuis l'app.
- Thème clair / sombre selon le téléphone.

## Installer l'app sur ton téléphone

1. Sur le téléphone, ouvre la page **[Releases](https://github.com/Hexelixx/scanneur/releases/latest)**
   dans Chrome et touche le fichier `Scanneur-vX.Y.Z.apk`.
2. Chrome peut afficher « Ce type de fichier peut être dangereux » : touche **Télécharger quand même**.
3. Une fois le téléchargement terminé, touche **Ouvrir**.
4. La première fois, Android indique que Chrome n'est pas autorisé à installer des applications :
   touche **Paramètres**, active **Autoriser depuis cette source**, puis reviens en arrière.
5. Touche **Installer**. Si Play Protect affiche un avertissement (app inconnue de Google),
   touche **Plus de détails › Installer quand même**.

Les mises à jour suivantes se font depuis l'app (écran **À propos › Vérifier les mises à jour**) :
la première fois, Android te demandera d'autoriser Scanneur à installer des applications.
**Tes projets sont conservés lors d'une mise à jour.**

## Publier une nouvelle version

1. Modifie le code, puis vérifie : `npm test` et `npm run build`.
2. (Facultatif) Écris les notes de version en français dans `release-notes/vX.Y.Z.md`
   (elles s'affichent dans la fenêtre « Mise à jour disponible » de l'app).
3. Crée et pousse le tag :
   ```bash
   git commit -am "Description du changement"
   git push
   git tag v1.0.1
   git push origin v1.0.1
   ```
4. Le workflow **Publier l'APK** (onglet *Actions* du dépôt) teste, compile, signe et publie
   `Scanneur-v1.0.1.apk` dans une nouvelle Release (~10 min).

Le numéro de version de l'app suit le tag : `versionName = 1.0.1`, `versionCode = 10001`
(majeur × 10 000 + mineur × 100 + correctif ; mineur et correctif doivent rester ≤ 99).

### Tester que l'app détecte la mise à jour

Avec la v1.0.0 installée, publie une v1.0.1 (étapes ci-dessus), puis dans l'app :
**À propos › Vérifier les mises à jour**. La fenêtre « Mise à jour disponible » doit apparaître avec
la version 1.0.1 et ses notes. (La vérification automatique, elle, n'a lieu qu'une fois par 24 h.)

## Signature (important)

L'APK est signé avec un keystore qui n'est **jamais** dans ce dépôt. Il est fourni au workflow via les
secrets GitHub `SCANNEUR_KEYSTORE_BASE64`, `SCANNEUR_KEYSTORE_PASSWORD` et `SCANNEUR_KEY_PASSWORD`
(l'alias de la clé, `scanneur`, est écrit dans le workflow). **Sans ce keystore et son mot de passe, impossible d'installer une mise à jour
par-dessus l'app existante** : garde-en une copie en lieu sûr.

## Développement

Prérequis : Node 24+. (Android Studio / le SDK Android ne sont nécessaires que pour compiler l'APK
localement ; le workflow GitHub s'en charge.)

```bash
npm install
npm test          # tests unitaires + détection sur images générées + vérification des PDF
npm run build     # compile la web app dans dist/
npx vite preview  # essai dans un navigateur (caméra du PC, galerie = sélecteur de fichiers)
npx cap sync android
```

### Organisation du code

| Dossier | Contenu |
| --- | --- |
| `src/core/` | Logique pure, testée : géométrie des coins, mise en page PDF, projets, versions, mises à jour |
| `src/cv/` | OpenCV : détection, redressement, filtres (exécutés dans un Web Worker) |
| `src/platform/` | Accès au téléphone : stockage, caméra, export PDF, mises à jour |
| `src/screens/` | Les écrans de l'app |
| `src/flow.ts` | Parcours photo → coins → filtre, sauvegardé à chaque étape |
| `android/` | Projet Android natif (Capacitor 9) + plugin maison `ScanneurNativePlugin` |
| `tests/` | Tests Vitest |

### Choix techniques

- **Capacitor 9** + Vite + TypeScript, sans framework d'interface.
- **@capacitor-community/camera-preview 8** (MIT) pour l'aperçu natif derrière la WebView transparente.
  Son code Java est compatible Capacitor 9 (il utilise `bridge.saveCall`, l'API de remplacement officielle),
  mais son `build.gradle` référence `proguard-android.txt`, refusé par l'Android Gradle Plugin 9 :
  `scripts/patch-plugins.mjs` corrige cette ligne (lancé par `npm install` et `npm run build`).
  L'alternative maintenue `@capgo/camera-preview` a été écartée : elle embarque Google Play Services
  et ML Kit (téléchargement de modèles depuis Google), contraire au fonctionnement 100 % hors ligne.
  Capture demandée à ~12 Mpx (sans précision, le plugin se limite à 2 Mpx).
- **Galerie** : `Camera.pickImages` (et non `chooseFromGallery`) car c'est la méthode dont le résultat est
  rendu via `appRestoredResult` si Android tue l'app pendant la sélection.
- **OpenCV.js 5** (Apache 2.0) embarqué dans l'APK (`public/opencv/`, copié depuis `@techstark/opencv-js`),
  chargé en arrière-plan dans un Web Worker dès le démarrage.
- **Mises à jour** : `@capacitor/file-transfer` pour le téléchargement avec progression, et un petit plugin
  natif maison pour l'installation (FileProvider + `REQUEST_INSTALL_PACKAGES`) et l'ouverture des réglages.
- **jsPDF** (MIT) pour le PDF, **SortableJS** (MIT) pour le glisser-déposer.

## Licence

MIT. Bibliothèques tierces : OpenCV (Apache 2.0), jsPDF (MIT), SortableJS (MIT), Capacitor et plugins (MIT).
