/**
 * Périmètre conseiller = toute son IEP : plusieurs conseillers peuvent modifier les mêmes fiches (remplacement).
 * Pour éviter les conflits, un conseiller confirme avant de modifier une fiche saisie par un autre.
 */

/** Rôles qui ne sont pas concernés (validateurs et administration). */
const NON_CONSEILLER_ROLES = [
  'COORDONNATEUR',
  'IEPP',
  'SUPERVISEUR',
  'SUPERVISEUR_AENF',
  'DIRECTEUR',
  'ADMIN',
  'SUPER_ADMIN',
  'SUPER_ROOT',
];

export type AuthorEditUser = {
  currentSession?: { username?: string | null } | null;
  hasRole(role: string): boolean;
  hasAnyRole(roles: string[]): boolean;
};

function text(row: Record<string, unknown>, key: string): string | null {
  const v = row[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** Auteur de la fiche : propriétaire du workflow, sinon soumetteur, sinon auteur du centre. */
export function rowAuthorLogin(row: Record<string, unknown>): string | null {
  return text(row, 'workflowProprietaire') ?? text(row, 'workflowSoumisPar') ?? text(row, 'enregistrePar');
}

function authorLabel(row: Record<string, unknown>, login: string): string {
  const nom = text(row, 'conseillerNom');
  const centreAuthor = text(row, 'enregistrePar');
  const nomMatches = nom && (centreAuthor == null || centreAuthor.toLowerCase() === login.toLowerCase());
  return nomMatches && nom.toLowerCase() !== login.toLowerCase() ? `${nom} (${login})` : login;
}

/** Message de confirmation, ou {@code null} si aucune confirmation n'est nécessaire. */
export function otherAuthorEditMessage(
  auth: AuthorEditUser,
  row: Record<string, unknown> | null | undefined,
): string | null {
  if (!row || !auth.hasRole('CONSEILLER') || auth.hasAnyRole(NON_CONSEILLER_ROLES)) {
    return null;
  }
  const me = auth.currentSession?.username?.trim().toLowerCase();
  const author = rowAuthorLogin(row);
  if (!me || !author || author.toLowerCase() === me) {
    return null;
  }
  return (
    `Cette donnée a été enregistrée par ${authorLabel(row, author)}.\n\n` +
    'Un autre conseiller de votre IEP y travaille peut-être. Voulez-vous vraiment la modifier ?'
  );
}

/**
 * Demande confirmation au conseiller avant de modifier la fiche d'un autre auteur.
 * Retourne {@code true} si la modification peut continuer.
 */
export function confirmEditOfOtherAuthor(
  auth: AuthorEditUser,
  row: Record<string, unknown> | null | undefined,
  confirmFn: (message: string) => boolean = (m) => window.confirm(m),
): boolean {
  const message = otherAuthorEditMessage(auth, row);
  return message == null || confirmFn(message);
}
