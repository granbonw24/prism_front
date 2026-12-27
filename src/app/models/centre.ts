export type RefOption = { id: number; libelle?: string; code?: string };
export type TypePromoteur = 'PHYSIQUE' | 'MORALE';

export type PromoteurPersonnePhysique = {
  libellePersonnePhysique?: string | null;
  nom?: string | null;
  prenom?: string | null;
  contact?: string | null;
  fonction?: string | null;
  sexe?: string | null;
  /** ISO yyyy-MM-dd */
  dateNaissance?: string | null;
  anciennete?: string | null;
  boitePostale?: string | null;
  niveauEtudes?: string | null;
  civilite?: string | null;
  mail?: string | null;
  idOrganisationFaitiere?: number | null;
  libelleOrganisationFaitiere?: string | null;
};

export type PromoteurPersonneMorale = {
  denomination?: string | null;
  nomProgramme?: string | null;
  nomRepresentant?: string | null;
  contact?: string | null;
  boitePostale?: string | null;
  mail?: string | null;
  idTypePersonneMorale?: number | null;
  libelleTypePersonneMorale?: string | null;
};

export type PromoteurDetails = {
  idPromoteur?: number | null;
  codePromoteur?: string | null;
  libellePromoteur?: string | null;
  typePromoteur?: TypePromoteur | null;
  personnePhysique?: PromoteurPersonnePhysique | null;
  personneMorale?: PromoteurPersonneMorale | null;
};

export type PromoteurOption = RefOption & { details?: PromoteurDetails | null };

/** Libellé promoteur pour listes déroulantes (identification sans ouvrir la fiche). */
export function promoteurSelectLabel(option: PromoteurOption): string {
  const parts: string[] = [];
  const libelle = (option.details?.libellePromoteur ?? option.libelle)?.trim();
  if (libelle) {
    parts.push(libelle);
  }
  const code = (option.details?.codePromoteur ?? option.code)?.trim();
  if (code) {
    parts.push(`code ${code}`);
  }
  const dn = option.details?.personnePhysique?.dateNaissance?.trim();
  if (dn) {
    parts.push(`né ${dn}`);
  }
  const pm = option.details?.personneMorale?.denomination?.trim();
  if (pm) {
    parts.push(pm);
  }
  if (parts.length > 0) {
    return parts.join(' · ');
  }
  return `#${option.id}`;
}

function normalizeTypePromoteur(raw: unknown): TypePromoteur | null {
  if (raw === 'PHYSIQUE' || raw === 'MORALE') return raw;
  if (typeof raw === 'string') {
    const u = raw.trim().toUpperCase();
    if (u === 'PHYSIQUE' || u === 'MORALE') return u;
    return null;
  }
  if (typeof raw === 'object' && raw !== null) {
    const o = raw as Record<string, unknown>;
    const nested = o['name'];
    if (nested !== undefined) return normalizeTypePromoteur(nested);
  }
  return null;
}

/** Détails promoteur renvoyés par l’API (normalise l’énum et déduit le type si absent). */
export function promoteurDetailsFromApi(value: unknown): PromoteurDetails | null {
  if (!value || typeof value !== 'object') return null;
  const p = value as Record<string, unknown>;
  const personnePhysiqueRaw = p['personnePhysique'] as Record<string, unknown> | null | undefined;
  const personnePhysique =
    personnePhysiqueRaw != null && typeof personnePhysiqueRaw === 'object'
      ? ({
          ...personnePhysiqueRaw,
          dateNaissance:
            typeof personnePhysiqueRaw['dateNaissance'] === 'string'
              ? (personnePhysiqueRaw['dateNaissance'] as string)
              : personnePhysiqueRaw['dateNaissance'] != null
                ? String(personnePhysiqueRaw['dateNaissance'])
                : null,
        } as PromoteurPersonnePhysique)
      : null;
  const personneMorale = (p['personneMorale'] as PromoteurPersonneMorale | null | undefined) ?? null;
  let typePromoteur = normalizeTypePromoteur(p['typePromoteur']);
  if (typePromoteur == null && personneMorale != null && typeof personneMorale === 'object') {
    typePromoteur = 'MORALE';
  }
  if (typePromoteur == null && personnePhysique != null && typeof personnePhysique === 'object') {
    typePromoteur = 'PHYSIQUE';
  }
  const idRaw = p['idPromoteur'] ?? p['id'];
  let idPromoteur: number | null = null;
  if (typeof idRaw === 'number' && Number.isFinite(idRaw)) {
    idPromoteur = idRaw;
  } else if (idRaw != null && String(idRaw).trim() !== '') {
    const n = Number(idRaw);
    if (Number.isFinite(n)) idPromoteur = n;
  }
  return {
    idPromoteur,
    codePromoteur: (p['codePromoteur'] as string | undefined) ?? null,
    libellePromoteur: (p['libellePromoteur'] as string | undefined) ?? null,
    typePromoteur,
    personnePhysique,
    personneMorale,
  };
}

/** Réponse Spring Data pour les listes paginées (`GET` centres). */
export type SpringPage<T> = {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
};

/** Ligne renvoyée par {@code GET /api/visites} (fiche document liée à un centre Alpha). */
export type VisiteDocumentRow = {
  id: number;
  codeDocument?: string | null;
  existe?: string | null;
  ajour?: string | null;
  bientenu?: string | null;
  respmethode?: string | null;
  bienrensigne?: string | null;
  idCentreAlpha?: number | null;
  codeCentre?: string | null;
  libelleAlpha?: string | null;
  idNatureDocument?: number | null;
  libelleNatureDocument?: string | null;
  idTypeDocument?: number | null;
  codeTypeDocument?: string | null;
  libelleTypeDocument?: string | null;
};

export type CentreRefDetails = {
  id?: number | null;
  code?: string | null;
  libelle?: string | null;
};

export type CentreNiveauDetails = {
  id?: number | null;
  niveauId?: number | null;
  codeNiveau?: string | null;
  libelleNiveau?: string | null;
  anneeScolaire?: CentreRefDetails | null;
  nombreSalle?: number | null;
};

/** Ligne liste + détail enrichi (`GET …/:id`). */
export type CentreDetailRow = CentreRow & {
  /** Détail Alpha : IDs FK (affichage de secours). */
  idCompagne?: number | null;
  idCategorieCentreAlpha?: number | null;
  idTypeAlpha?: number | null;
  idRegimeAlpha?: number | null;
  localite?: CentreRefDetails | null;
  iep?: CentreRefDetails | null;
  drena?: CentreRefDetails | null;
  commune?: CentreRefDetails | null;
  sousPrefecture?: CentreRefDetails | null;
  departement?: CentreRefDetails | null;
  region?: CentreRefDetails | null;
  naturecentre?: CentreRefDetails | null;
  periodicite?: CentreRefDetails | null;
  autoriteAutorisation?: CentreRefDetails | null;
  campagne?: CentreRefDetails | null;
  categorieCentreAlpha?: CentreRefDetails | null;
  typeAlpha?: CentreRefDetails | null;
  regimeAlpha?: CentreRefDetails | null;
  niveaux?: CentreNiveauDetails[] | null;
  /** Champs propres au détail CEC (API). */
  ecoleTutrice?: string | null;
  anneeCreation?: number | null;
  /** Détail SIE : type (référentiel type_sie). */
  idTypeSie?: number | null;
  typeSie?: CentreRefDetails | null;
};

export type CentreRow = {
  idCentre: number;
  codeCentre?: string | null;
  codeType?: string | null;
  libelle?: string | null;
  idLocalite?: number | null;
  idIep?: number | null;
  idNaturecentre?: number | null;
  idPeriodicite?: number | null;
  idAutoriteAutorisation?: number | null;
  idPromoteur?: number | null;
  autorisation?: boolean | null;
  estElectrifie?: boolean | null;
  aDeLeau?: boolean | null;
  nombreVisite?: number | null;
  totalApprenants?: number | null;
  totalHommes?: number | null;
  totalFemmes?: number | null;
  latitudeGps?: string | null;
  longitudeGps?: string | null;
  gpsValide?: boolean | null;
  structurePartenaire?: string | null;
  nomPartenaire?: string | null;
  localisationCentre?: string | null;
  nomMilieuImplentation?: string | null;
  encadreurNonMena?: string | null;
  encadrerParMena?: boolean | null;
  promoteur?: PromoteurDetails | null;
  /** Présents sur le détail / liste CEC lorsque l’API les renvoie. */
  ecoleTutrice?: string | null;
  anneeCreation?: number | null;
  /** {@code false} = exclu des statistiques. */
  actif?: boolean | null;
  /** Login du conseiller qui a enregistré le centre. */
  enregistrePar?: string | null;
  /** Nom affiché du conseiller (prénoms + nom). */
  conseillerNom?: string | null;
  /** Libellés d'affichage fournis par l'API de liste (évite de télécharger les référentiels). */
  libelleLocalite?: string | null;
  libelleIep?: string | null;
  libelleNature?: string | null;
  libellePromoteur?: string | null;
  /** Nom affiché du coordonnateur de l’IEP (référent géographique, listes centres). */
  coordonnateurNom?: string | null;
};

export function conseillerDisplayName(
  row: Pick<CentreRow, 'conseillerNom' | 'enregistrePar'> | null | undefined,
): string {
  const nom = row?.conseillerNom?.trim();
  if (nom) {
    return nom;
  }
  const login = row?.enregistrePar?.trim();
  return login || '—';
}

export function coordonnateurDisplayName(
  row: Pick<CentreRow, 'coordonnateurNom'> | null | undefined,
): string {
  return row?.coordonnateurNom?.trim() || '—';
}

/** Ligne liste Alpha (même forme que `CentreTypeListItem` côté API). */
export type AlphaRow = CentreRow;

export type LocaliteOption = {
  id: number;
  codeLocalite?: string | null;
  nomLocalite?: string | null;
  code?: string | null;
  libelle?: string | null;
  commune?: CentreRefDetails | null;
  sousPrefecture?: CentreRefDetails | null;
  milieuImplantation?: CentreRefDetails | null;
};

export type IepOption = {
  id: number;
  codeIep?: string | null;
  nomIep?: string | null;
  code?: string | null;
  libelle?: string | null;
  drena?: CentreRefDetails | null;
};

export type SousPrefectureOption = RefOption & {
  departement?: CentreRefDetails | null;
};

export type DepartementOption = RefOption & {
  region?: CentreRefDetails | null;
};

export type NatureOption = {
  id: number;
  codeNatureCentre?: string | null;
  libelleNatureCentre?: string | null;
  code?: string | null;
  libelle?: string | null;
};

export type PeriodiciteOption = {
  id: number;
  codePeriodicite?: string | null;
  libellePeriodicite?: string | null;
  code?: string | null;
  libelle?: string | null;
};

export type AutoriteOption = {
  id: number;
  codeAutorisation?: string | null;
  libelleAutoriteAutorisation?: string | null;
  code?: string | null;
  libelle?: string | null;
};

export type AlphaNiveauPayload = {
  niveauAlphaId: number;
  codeNiveauAlpha?: string | null;
  libelleNiveauAlpha: string;
};

export type CentreTypeNiveauPayload = {
  anneeScolaireId: number | null;
  niveauId: number | null;
  nombreSalle?: number | null;
  codeNiveau?: string | null;
};

export type AlphaFullCreatePayload = {
  campagneId: number;
  categorieCentreAlphaId: number;
  typeAlphaId: number;
  regimeAlphaId: number;
  libelleAlpha: string;
  promoteur: PromoteurUpsertPayload;
  centre: {
    localiteId: number;
    periodiciteId?: number | null;
    iepId: number;
    autoriteAutorisationId?: number | null;
    natureCentreId: number;
    autorisation?: boolean | null;
    encadreurNonMena?: string | null;
    encadrerParMena?: boolean | null;
    estElectrifie?: boolean | null;
    aDeLeau?: boolean | null;
    nombreVisite?: number | null;
    totalApprenants?: number | null;
    totalHommes?: number | null;
    totalFemmes?: number | null;
    latitudeGps?: string | null;
    longitudeGps?: string | null;
    gpsValide?: boolean | null;
    structurePartenaire?: string | null;
    nomPartenaire?: string | null;
    localisationCentre?: string | null;
    idMilieuImplentation?: number | null;
    dateCreationDaaje?: string | null;
  };
  niveaux?: AlphaNiveauPayload[];
};

export type SimpleCentreFullCreatePayload = {
  libelle: string;
  /** Métadonnées CEC (ignorées côté API pour CP / SIE). */
  ecoleTutrice?: string | null;
  anneeCreation?: number | null;
  promoteur: PromoteurUpsertPayload;
  centre: {
    localiteId: number;
    periodiciteId?: number | null;
    iepId: number;
    autoriteAutorisationId?: number | null;
    natureCentreId: number;
    autorisation?: boolean | null;
    encadreurNonMena?: string | null;
    encadrerParMena?: boolean | null;
    estElectrifie?: boolean | null;
    aDeLeau?: boolean | null;
    nombreVisite?: number | null;
    totalApprenants?: number | null;
    totalHommes?: number | null;
    totalFemmes?: number | null;
    latitudeGps?: string | null;
    longitudeGps?: string | null;
    gpsValide?: boolean | null;
    structurePartenaire?: string | null;
    nomPartenaire?: string | null;
    localisationCentre?: string | null;
    idMilieuImplentation?: number | null;
    dateCreationDaaje?: string | null;
  };
  niveaux?: CentreTypeNiveauPayload[];
  /** SIE : type sélectionné à l’enregistrement (réf. niveau SIE/CEC). */
  typeSieId?: number | null;
};

export type PromoteurUpsertPayload = {
  id?: number | null;
  libellePromoteur?: string | null;
  typePromoteur?: TypePromoteur | null;
  personnePhysique?: {
    libellePersonnePhysique?: string | null;
    nom?: string | null;
    prenom?: string | null;
    contact?: string | null;
    fonction?: string | null;
    sexe?: string | null;
    dateNaissance?: string | null;
    anciennete?: string | null;
    boitePostale?: string | null;
    niveauEtudes?: string | null;
    civilite?: string | null;
    mail?: string | null;
    idOrganisationFaitiere?: number | null;
  } | null;
  personneMorale?: {
    denomination?: string | null;
    nomProgramme?: string | null;
    nomRepresentant?: string | null;
    contact?: string | null;
    boitePostale?: string | null;
    mail?: string | null;
    idTypePersonneMorale?: number | null;
  } | null;
};

/** Libellés des listes déroulantes filtres (code — libellé). */
export function refOptionLabel(o: RefOption): string {
  const c = o.code?.trim();
  const l = o.libelle?.trim();
  if (c && l) return `${c} — ${l}`;
  if (c) return c;
  if (l) return l;
  return `#${o.id}`;
}

export function refOptionLibelle(o: RefOption): string {
  const l = o.libelle?.trim();
  return l || `#${o.id}`;
}

export function localiteOptionLabel(l: LocaliteOption): string {
  const n = l.nomLocalite?.trim() || l.libelle?.trim();
  const c = l.codeLocalite?.trim() || l.code?.trim();
  return n || c || `#${l.id}`;
}

/** Libellé select (nom / libellé uniquement). */
export function localiteSelectLabel(l: LocaliteOption): string {
  return l.nomLocalite?.trim() || l.libelle?.trim() || `#${l.id}`;
}

export function iepOptionLabel(i: IepOption): string {
  const n = i.nomIep?.trim() || i.libelle?.trim();
  const c = i.codeIep?.trim() || i.code?.trim();
  return n || c || `#${i.id}`;
}

export function iepSelectLabel(i: IepOption): string {
  return i.nomIep?.trim() || i.libelle?.trim() || `#${i.id}`;
}

export function natureOptionLabel(n: NatureOption): string {
  const l = n.libelleNatureCentre?.trim() || n.libelle?.trim();
  const c = n.codeNatureCentre?.trim() || n.code?.trim();
  return l || c || `#${n.id}`;
}

export function natureSelectLabel(n: NatureOption): string {
  return n.libelleNatureCentre?.trim() || n.libelle?.trim() || `#${n.id}`;
}

export function periodiciteOptionLabel(p: PeriodiciteOption): string {
  const l = p.libellePeriodicite?.trim() || p.libelle?.trim();
  const c = p.codePeriodicite?.trim() || p.code?.trim();
  return l || c || `#${p.id}`;
}

export function periodiciteSelectLabel(p: PeriodiciteOption): string {
  return p.libellePeriodicite?.trim() || p.libelle?.trim() || `#${p.id}`;
}

export function autoriteOptionLabel(a: AutoriteOption): string {
  const l = a.libelleAutoriteAutorisation?.trim() || a.libelle?.trim();
  const c = a.codeAutorisation?.trim() || a.code?.trim();
  if (c && l) {
    return `${c} — ${l}`;
  }
  return l || c || `#${a.id}`;
}

export function autoriteSelectLabel(a: AutoriteOption): string {
  return a.libelleAutoriteAutorisation?.trim() || a.libelle?.trim() || `#${a.id}`;
}

/** Normalise une ligne API enrichie `{ id, code, libelle }` ou entité JPA complète. */
export function autoriteOptionFromApi(value: Record<string, unknown>): AutoriteOption {
  const libelle = String(value['libelleAutoriteAutorisation'] ?? value['libelle'] ?? '').trim();
  const code = String(value['codeAutorisation'] ?? value['code'] ?? '').trim();
  return {
    id: Number(value['id'] ?? 0),
    libelleAutoriteAutorisation: libelle || null,
    codeAutorisation: code || null,
    libelle: libelle || null,
    code: code || null,
  };
}
