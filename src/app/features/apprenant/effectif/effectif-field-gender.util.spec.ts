import {
  effectifCoherenceViolations,
  effectifFieldGender,
  isEffectifGenderPartitionPart,
  isNationalityPairForm,
} from './effectif-field-gender.util';
import { EFFECTIF_CEPE_CEC_CREATE_FIELDS, EFFECTIF_CEPE_CP_CREATE_FIELDS } from './effectif-integration-forms.data';

const ALPHA_FIELDS = [
  { key: 'effectifAlphaNiveauH' },
  { key: 'effectifAlphaNiveauF' },
  { key: 'effectifAlphaMoins15H' },
  { key: 'effectifAlphaMoins15F' },
  { key: 'effectifAlphaMoins15IvoirienH' },
  { key: 'effectifAlphaMoins15HandicapH' },
];

const CP_FIELDS = [
  { key: 'effectifCpNiveauH' },
  { key: 'effectifCpNiveauF' },
  { key: 'effectifCp911IvoirienH' },
  { key: 'effectifCp911NonIvoirienH' },
  { key: 'effectifCp911HandicapH' },
];

describe('effectifFieldGender', () => {
  it('détecte Garcon/Fille avant le suffixe Cec', () => {
    expect(effectifFieldGender('effectifCepeCandidatGarconCec')).toBe('H');
    expect(effectifFieldGender('effectifCepeCandidatFilleCec')).toBe('F');
    expect(effectifFieldGender('effectifCepeAdmisGarconCec')).toBe('H');
    expect(effectifFieldGender('effectifCepeAdmisFilleCec')).toBe('F');
  });

  it('détecte HCp / FCp', () => {
    expect(effectifFieldGender('effectifCepeCandidatHCp')).toBe('H');
    expect(effectifFieldGender('effectifCepeCandidatFCp')).toBe('F');
  });

  it('ignore les champs sans genre', () => {
    expect(effectifFieldGender('effectifCepeCandidatIvoirienCec')).toBeNull();
  });

  it('détecte une tranche d’âge terminée par H/F après un chiffre', () => {
    expect(effectifFieldGender('effectifAlphaMoins15H')).toBe('H');
    expect(effectifFieldGender('effectifAlphaMoins15F')).toBe('F');
  });
});

describe('isEffectifGenderPartitionPart — CEPE', () => {
  it('CEC : seuls les candidats H/F (pas handicap / admis / ivoiriens) comptent pour le total', () => {
    const parts = EFFECTIF_CEPE_CEC_CREATE_FIELDS.filter((f) =>
      isEffectifGenderPartitionPart(f, EFFECTIF_CEPE_CEC_CREATE_FIELDS),
    ).map((f) => f.key);
    expect(parts).toEqual(['effectifCepeCandidatFilleCec', 'effectifCepeCandidatGarconCec']);
  });

  it('CP : mêmes règles sur les clés HCp / FCp', () => {
    const parts = EFFECTIF_CEPE_CP_CREATE_FIELDS.filter((f) =>
      isEffectifGenderPartitionPart(f, EFFECTIF_CEPE_CP_CREATE_FIELDS),
    ).map((f) => f.key);
    expect(parts).toEqual(['effectifCepeCandidatFCp', 'effectifCepeCandidatHCp']);
  });
});

describe('isEffectifGenderPartitionPart — Alpha / CP', () => {
  it('Alpha : seules les tranches d’âge H/F partitionnent (pas ivoirien / handicap / totaux)', () => {
    const parts = ALPHA_FIELDS.filter((f) => isEffectifGenderPartitionPart(f, ALPHA_FIELDS)).map((f) => f.key);
    expect(parts).toEqual(['effectifAlphaMoins15H', 'effectifAlphaMoins15F']);
  });

  it('CP : ivoirien + non-ivoirien partitionnent, handicap est un sous-ensemble', () => {
    const parts = CP_FIELDS.filter((f) => isEffectifGenderPartitionPart(f, CP_FIELDS)).map((f) => f.key);
    expect(parts).toEqual(['effectifCp911IvoirienH', 'effectifCp911NonIvoirienH']);
    expect(isNationalityPairForm(CP_FIELDS)).toBe(true);
  });
});

describe('effectifCoherenceViolations', () => {
  it('refuse ivoirien + non-ivoirien tous deux à 0 si le total H n’est pas 0', () => {
    const messages = effectifCoherenceViolations(
      {
        effectifCpNiveauH: 25,
        effectifCpNiveauF: 0,
        effectifCp911IvoirienH: 0,
        effectifCp911NonIvoirienH: 0,
        effectifCp911HandicapH: 0,
      },
      CP_FIELDS.map((f) => ({ ...f, label: f.key })),
    );
    expect(messages.some((m) => m.includes('tous les deux à 0'))).toBe(true);
  });

  it('accepte tous ivoiriens (non-ivoirien = 0)', () => {
    const messages = effectifCoherenceViolations(
      {
        effectifCpNiveauH: 25,
        effectifCpNiveauF: 0,
        effectifCp911IvoirienH: 25,
        effectifCp911NonIvoirienH: 0,
        effectifCp911HandicapH: 3,
      },
      CP_FIELDS.map((f) => ({ ...f, label: f.key })),
    );
    expect(messages).toEqual([]);
  });
});

describe('effectifCoherenceViolations — CEPE CEC (retours de tests)', () => {
  const valid = (): Record<string, number> => ({
    effectifCepeCecNiveauH: 10,
    effectifCepeCecNiveauF: 8,
    effectifCepeCandidatFilleCec: 8,
    effectifCepeCandidatGarconCec: 10,
    effectifCepeCandidatIvoirienCec: 15,
    effectifCepeCandidatHandicapFilleCec: 2,
    effectifCepeCandidatHandicapGarconCec: 1,
    effectifCepeAdmisFilleCec: 6,
    effectifCepeAdmisGarconCec: 7,
    effectifCepeAdmisIvoirienCec: 12,
    effectifCepeAdmisHandicapFilleCec: 1,
    effectifCepeAdmisHandicapGarconCec: 1,
  });

  it('accepte une saisie cohérente', () => {
    expect(effectifCoherenceViolations(valid(), EFFECTIF_CEPE_CEC_CREATE_FIELDS)).toEqual([]);
  });

  it('refuse admises > candidates', () => {
    const v = { ...valid(), effectifCepeAdmisFilleCec: 9 };
    expect(effectifCoherenceViolations(v, EFFECTIF_CEPE_CEC_CREATE_FIELDS).join(' ')).toContain('ne peut pas dépasser');
  });

  it('refuse admis handicap > candidats handicap', () => {
    const v = { ...valid(), effectifCepeAdmisHandicapGarconCec: 2 };
    expect(effectifCoherenceViolations(v, EFFECTIF_CEPE_CEC_CREATE_FIELDS).length).toBeGreaterThan(0);
  });

  it('refuse candidats ivoiriens > garçons + filles', () => {
    const v = { ...valid(), effectifCepeCandidatIvoirienCec: 19 };
    expect(effectifCoherenceViolations(v, EFFECTIF_CEPE_CEC_CREATE_FIELDS).join(' ')).toContain('(18)');
  });
});

describe('effectifCoherenceViolations — Moins de 6 ans (CEC)', () => {
  const fields = [
    { key: 'effectifCecNiveauH', label: 'Total H' },
    { key: 'effectifCecNiveauF', label: 'Total F' },
    { key: 'effectifCecMoinsDe6H', label: 'Moins de 6 ans H' },
    { key: 'effectifCecMoinsDe6IvoirienH', label: 'Moins de 6 ans Ivoirien H' },
    { key: 'effectifCecMoins3H', label: 'Moins 3 H' },
    { key: 'effectifCec35H', label: '3-5 H' },
    { key: 'effectifCec68H', label: '6-8 H' },
  ];
  it('plafonne au total du genre (pas aux tranches non encore saisies)', () => {
    const v = { effectifCecNiveauH: 5, effectifCecMoinsDe6H: 1, effectifCecMoins3H: 0, effectifCec35H: 0, effectifCec68H: 0 };
    expect(effectifCoherenceViolations(v, fields).join(' ')).not.toContain('Moins de 6 ans H (1) dépasse');
  });
  it('refuse toujours un dépassement du total', () => {
    const v = { effectifCecNiveauH: 5, effectifCecMoinsDe6H: 6 };
    expect(effectifCoherenceViolations(v, fields).join(' ')).toContain('Moins de 6 ans H (6) dépasse le plafond (5)');
  });
});
