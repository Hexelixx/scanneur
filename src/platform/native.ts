// Petit plugin natif maison (android/app/src/main/java/.../ScanneurNativePlugin.java) pour ce
// qu'aucun plugin officiel ne fait : installer un APK via FileProvider, savoir si l'installation
// depuis l'app est autorisée, ouvrir le bon écran de réglages, ouvrir un lien dans le navigateur.
import { registerPlugin } from '@capacitor/core';

export interface ScanneurNativePlugin {
  canInstallPackages(): Promise<{ value: boolean }>;
  openInstallSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  installApk(options: { path: string }): Promise<void>;
  openUrl(options: { url: string }): Promise<void>;
}

export const ScanneurNative = registerPlugin<ScanneurNativePlugin>('ScanneurNative', {
  web: () => ({
    canInstallPackages: async () => ({ value: false }),
    openInstallSettings: async () => undefined,
    openAppSettings: async () => undefined,
    installApk: async () => {
      throw new Error('Installation impossible dans un navigateur');
    },
    openUrl: async ({ url }: { url: string }) => {
      window.open(url, '_blank', 'noopener');
    },
  }) as unknown as ScanneurNativePlugin,
});
