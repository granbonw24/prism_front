import { confirmEditOfOtherAuthor, otherAuthorEditMessage, rowAuthorLogin } from './other-author-edit-confirm.util';

function auth(username: string, roles: string[]) {
  return {
    currentSession: { username },
    hasRole: (r: string) => roles.includes(r),
    hasAnyRole: (rs: string[]) => rs.some((r) => roles.includes(r)),
  };
}

describe('other-author-edit-confirm.util', () => {
  const c1 = auth('commission_1_conseiller_1', ['CONSEILLER']);

  it('priorise le propriétaire du workflow sur l’auteur du centre', () => {
    expect(rowAuthorLogin({ enregistrePar: 'a', workflowProprietaire: 'b' })).toBe('b');
    expect(rowAuthorLogin({ enregistrePar: 'a' })).toBe('a');
    expect(rowAuthorLogin({})).toBeNull();
  });

  it('ne demande rien pour sa propre saisie ou un auteur inconnu', () => {
    expect(otherAuthorEditMessage(c1, { enregistrePar: 'COMMISSION_1_CONSEILLER_1' })).toBeNull();
    expect(otherAuthorEditMessage(c1, { enregistrePar: null })).toBeNull();
  });

  it('demande confirmation pour la saisie d’un collègue, avec son nom', () => {
    const msg = otherAuthorEditMessage(c1, {
      enregistrePar: 'commission_1_conseiller_2',
      conseillerNom: 'KOUASSI Awa',
    });
    expect(msg).toContain('KOUASSI Awa (commission_1_conseiller_2)');
  });

  it('ne concerne pas les validateurs ni l’administration', () => {
    const coord = auth('coord', ['COORDONNATEUR']);
    const admin = auth('admin', ['ADMIN']);
    expect(otherAuthorEditMessage(coord, { enregistrePar: 'x' })).toBeNull();
    expect(otherAuthorEditMessage(admin, { enregistrePar: 'x' })).toBeNull();
  });

  it('bloque la modification si le conseiller annule', () => {
    const row = { workflowProprietaire: 'commission_1_conseiller_2' };
    expect(confirmEditOfOtherAuthor(c1, row, () => false)).toBeFalse();
    expect(confirmEditOfOtherAuthor(c1, row, () => true)).toBeTrue();
    expect(confirmEditOfOtherAuthor(c1, { workflowProprietaire: 'commission_1_conseiller_1' }, () => false)).toBeTrue();
  });
});
