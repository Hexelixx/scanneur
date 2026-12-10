import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hexelixx.scanneur',
  appName: 'Scanneur',
  webDir: 'dist',
  android: {
    // Fond transparent nécessaire pour voir l'aperçu caméra natif placé derrière la WebView.
    backgroundColor: '#00000000',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
