package com.hexelixx.scanneur;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Petites fonctions natives dont l'app a besoin pour les mises à jour et les autorisations.
 * (minSdk 26 : canRequestPackageInstalls et ACTION_MANAGE_UNKNOWN_APP_SOURCES sont toujours disponibles.)
 */
@CapacitorPlugin(name = "ScanneurNative")
public class ScanneurNativePlugin extends Plugin {

    /** L'utilisateur a-t-il autorisé Scanneur à installer des applications ? */
    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("value", getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(ret);
    }

    /** Ouvre directement le réglage « Installer des applis inconnues » de Scanneur. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Réglage introuvable sur ce téléphone", e);
        }
    }

    /** Ouvre la fiche de l'app dans les réglages (pour réautoriser la caméra). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Réglages introuvables", e);
        }
    }

    /** Lance l'installateur Android sur l'APK téléchargé (partagé via le FileProvider de l'app). */
    @PluginMethod
    public void installApk(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("Chemin manquant");
            return;
        }
        try {
            Context ctx = getContext();
            File file = path.startsWith("file:") ? new File(Uri.parse(path).getPath()) : new File(path);
            if (!file.exists()) {
                call.reject("Fichier de mise à jour introuvable");
                return;
            }
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Impossible de lancer l'installation : " + e.getMessage(), e);
        }
    }

    /** Ouvre un lien dans le navigateur (dernier recours pour télécharger la mise à jour). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("Lien manquant");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Aucun navigateur trouvé", e);
        }
    }
}
