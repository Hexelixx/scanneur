// Ouverture du sélecteur de galerie (sélection multiple possible) et import des images choisies.
import { handlePicked, rememberPick, forgetPick, type PickContext } from '../flow';
import { pickFromGallery, readPicked, type PickedImage } from '../platform/camera';
import { alertBox, busy } from '../ui/dialogs';
import { plural } from '../ui/dom';

export async function importPicked(ctx: PickContext, photos: PickedImage[]): Promise<void> {
  if (photos.length === 0) {
    await forgetPick();
    return;
  }
  const b = busy(photos.length > 1 ? `Import de ${plural(photos.length, 'image', 'images')}…` : 'Import de l’image…', photos.length > 1 ? 0 : null);
  try {
    await handlePicked(
      ctx,
      photos.map((p) => () => readPicked(p)),
      (i, n) => n > 1 && b.set(`Import de l’image ${i + 1} sur ${n}…`, i / n),
    );
  } catch (e) {
    await alertBox('Import impossible', e instanceof Error ? e.message : String(e));
  } finally {
    b.close();
  }
}

export async function openGallery(ctx: PickContext, multiple: boolean): Promise<void> {
  // Mémorisé AVANT d'ouvrir le sélecteur : si Android tue l'app pendant le choix,
  // on saura à la réouverture quoi faire des images (événement appRestoredResult).
  await rememberPick(ctx);
  let photos: PickedImage[];
  try {
    photos = await pickFromGallery(multiple);
  } catch (e) {
    await forgetPick();
    const msg = e instanceof Error ? e.message : String(e);
    // Annulation par l'utilisateur : rien à signaler.
    if (/cancel|annul|no image|No images picked/i.test(msg)) return;
    await alertBox('Galerie indisponible', msg);
    return;
  }
  await importPicked(ctx, photos);
}
