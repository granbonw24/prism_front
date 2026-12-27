import { HttpClient, HttpParams } from '@angular/common/http';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { MenaSelectOption, sortByLabel, toMenaSelectOptions } from '@shared/mena-searchable-select/mena-select-options.util';
import { catchError, forkJoin, map, Observable, of } from 'rxjs';

export type PersonnelCentreType = 'ALPHA' | 'CEC' | 'CP' | 'SIE';

export type PersonnelCentreOption = {
  id?: number;
  codeCentre?: string | null;
  libelle?: string | null;
  localisationCentre?: string | null;
  centreType?: PersonnelCentreType;
};

const CENTRE_API_BY_TYPE: Record<PersonnelCentreType, string> = {
  ALPHA: '/api/alpha',
  CEC: '/api/cec',
  CP: '/api/cp',
  SIE: '/api/sie',
};

const ALL_TYPES: PersonnelCentreType[] = ['ALPHA', 'CEC', 'CP', 'SIE'];

/** Nombre de centres proposés par recherche (répartis entre les types affichés). */
const SEARCH_SIZE = 20;

export function personnelCentreLabel(c: PersonnelCentreOption): string {
  const libelle = c.libelle?.trim() || c.localisationCentre?.trim();
  return libelle || `Centre #${c.id ?? '?'}`;
}

/**
 * Sélection d'un centre pour le personnel (alpha / cec / cp / sie, même périmètre que le menu Centres) par
 * recherche serveur : remplace le téléchargement complet des centres (plusieurs Mo, tronqué à 2000 par type).
 * Les centres déjà rencontrés sont conservés dans {@link centres} (type du centre choisi, libellé affiché).
 */
export class PersonnelCentreLookup {
  readonly centres: PersonnelCentreOption[] = [];

  constructor(
    private readonly http: HttpClient,
    private readonly apiBaseUrl: string,
    private readonly typeFilter: () => '' | PersonnelCentreType,
  ) {}

  /** À passer à {@code [remoteSearch]} du sélecteur. */
  readonly search = (q: string): Observable<MenaSelectOption[]> => {
    const types = this.types();
    const size = Math.max(5, Math.ceil(SEARCH_SIZE / types.length));
    return this.fetch(types, { page: '0', size: String(size), sort: 'id,asc', ...(q ? { q } : {}) }).pipe(
      map((found) => toMenaSelectOptions(sortByLabel(found, personnelCentreLabel), (c) => c.id ?? null, personnelCentreLabel)),
    );
  };

  find(id: number | null | undefined): PersonnelCentreOption | undefined {
    return id == null ? undefined : this.centres.find((c) => c.id === id);
  }

  /** Charge un centre précis (lien direct, modification) ; ne fait rien s'il est déjà connu. */
  ensureLoaded(id: number | null | undefined): Observable<PersonnelCentreOption | undefined> {
    if (id == null || this.find(id)) {
      return of(this.find(id));
    }
    return this.fetch(this.types(), { page: '0', size: '1', id: String(id) }).pipe(map(() => this.find(id)));
  }

  options(): MenaSelectOption[] {
    return toMenaSelectOptions(this.centres, (c) => c.id ?? null, personnelCentreLabel);
  }

  private types(): PersonnelCentreType[] {
    const t = this.typeFilter();
    return t ? [t] : ALL_TYPES;
  }

  private fetch(types: PersonnelCentreType[], query: Record<string, string>): Observable<PersonnelCentreOption[]> {
    const params = new HttpParams({ fromObject: query });
    return forkJoin(
      types.map((type) =>
        this.http.get<unknown>(`${this.apiBaseUrl}${CENTRE_API_BY_TYPE[type]}`, { params }).pipe(
          map((body) => (unwrapListBody(body) as Record<string, unknown>[]).map((row) => mapRow(row, type))),
          catchError(() => of([] as PersonnelCentreOption[])),
        ),
      ),
    ).pipe(
      map((lists) => {
        const found = lists.flat();
        for (const c of found) {
          if (c.id != null && !this.centres.some((x) => x.id === c.id)) {
            this.centres.push(c);
          }
        }
        return found;
      }),
    );
  }
}

function mapRow(row: Record<string, unknown>, type: PersonnelCentreType): PersonnelCentreOption {
  const idRaw = row['idCentre'] ?? row['id'];
  const id = typeof idRaw === 'number' ? idRaw : idRaw != null ? Number(idRaw) : undefined;
  return {
    id: Number.isFinite(id) ? id : undefined,
    codeCentre: (row['codeCentre'] ?? row['codeType'] ?? null) as string | null,
    libelle: (row['libelle'] ?? null) as string | null,
    localisationCentre: (row['localisationCentre'] ?? null) as string | null,
    centreType: type,
  };
}
