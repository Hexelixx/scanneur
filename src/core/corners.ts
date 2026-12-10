import { defaultQuad, isValidQuad, type Quad } from './geometry';

export const MSG_DETECTED = 'Vérifie les coins';
export const MSG_NOT_DETECTED = 'Feuille non détectée — place les 4 coins toi-même';

/** État initial de l'écran de vérification des coins, selon le résultat de la détection. */
export function initialCorners(detected: Quad | null, width: number, height: number) {
  if (detected && isValidQuad(detected)) {
    return { detected: true, corners: detected, message: MSG_DETECTED };
  }
  return { detected: false, corners: defaultQuad(width, height), message: MSG_NOT_DETECTED };
}
