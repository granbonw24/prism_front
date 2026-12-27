/** Colonnes « code » masquées dans les listes (libellés métier affichés à la place). */
export function isCodeListColumn(key: string): boolean {
  if (key === 'code' || key === 'id') {
    return true;
  }
  if (/^code[A-Z]/.test(key)) {
    return true;
  }
  return false;
}

const HIDDEN_AUTEUR_KEYS = new Set([
  'enregistrePar',
  'centreEnregistrePar',
  'idIep',
  'workflowValideCoordPar',
  'workflowValideSupPar',
  'workflowValideCentralPar',
]);

export function filterVisibleListColumns(keys: readonly string[]): string[] {
  return keys.filter((k) => !isCodeListColumn(k) && !HIDDEN_AUTEUR_KEYS.has(k));
}
