import { HttpClient, HttpParams } from '@angular/common/http';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { MenaSelectOption, sortByLabel } from '@shared/mena-searchable-select/mena-select-options.util';
import { catchError, map, Observable, of } from 'rxjs';

/** Centre Alpha tel que renvoyé par {@code /api/alpha} ou embarqué dans une fiche ({@code row.alpha}). */
export type AlphaCentreOption = {
  idCentre?: number | null;
  id?: number | null;
  codeCentre?: string | null;
  code?: string | null;
  libelle?: string | null;
};

/** Centres proposés par recherche dans les formulaires. */
const SEARCH_SIZE = 20;

export function alphaCentreId(a: AlphaCentreOption | null | undefined): number | null {
  const v = a?.idCentre ?? a?.id ?? null;
  return v == null ? null : Number(v);
}

export function alphaCentreLabel(a: AlphaCentreOption): string {
  return a.libelle?.trim() || `Centre #${alphaCentreId(a) ?? '—'}`;
}

/**
 * Centres Alpha des écrans Contrôle / Évaluation / Visite, sans téléchargement complet (jusqu'à 2000 centres,
 * et tronqué au-delà) :
 * - filtres : centres présents dans les fiches chargées ({@link rememberFromRows}) ;
 * - formulaire : recherche serveur ({@link search}) ;
 * - lien direct (centre en paramètre) : chargement ciblé ({@link ensureLoaded}).
 * {@link known} reste trié par libellé et conserve tout centre rencontré.
 */
export class AlphaCentreLookup {
  known: AlphaCentreOption[] = [];

  constructor(
    private readonly http: HttpClient,
    private readonly apiBaseUrl: string,
  ) {}

  readonly search = (q: string): Observable<MenaSelectOption[]> => {
    const params = new HttpParams({
      fromObject: { page: '0', size: String(SEARCH_SIZE), sort: 'id,asc', ...(q ? { q } : {}) },
    });
    return this.fetch(params).pipe(
      map((found) =>
        sortByLabel(found, alphaCentreLabel).map((a) => ({ value: alphaCentreId(a), label: alphaCentreLabel(a) })),
      ),
    );
  };

  /** Centres embarqués dans les fiches (id + libellé) : alimente les filtres sans requête. */
  rememberFromRows(alphas: Array<AlphaCentreOption | null | undefined>): void {
    this.remember(alphas.filter((a): a is AlphaCentreOption => alphaCentreId(a) != null));
  }

  ensureLoaded(id: number | null | undefined): Observable<void> {
    if (id == null || this.known.some((a) => alphaCentreId(a) === Number(id))) {
      return of(undefined);
    }
    return this.fetch(new HttpParams({ fromObject: { page: '0', size: '1', id: String(id) } })).pipe(map(() => undefined));
  }

  private fetch(params: HttpParams): Observable<AlphaCentreOption[]> {
    return this.http.get<unknown>(`${this.apiBaseUrl}/api/alpha`, { params }).pipe(
      map((body) => unwrapListBody(body) as AlphaCentreOption[]),
      catchError(() => of([] as AlphaCentreOption[])),
      map((found) => {
        this.remember(found);
        return found;
      }),
    );
  }

  private remember(found: AlphaCentreOption[]): void {
    let changed = false;
    const next = [...this.known];
    for (const a of found) {
      const id = alphaCentreId(a);
      if (id == null) continue;
      const i = next.findIndex((x) => alphaCentreId(x) === id);
      if (i < 0) {
        next.push({ ...a, idCentre: id });
        changed = true;
      } else if (!next[i].libelle && a.libelle) {
        next[i] = { ...next[i], libelle: a.libelle };
        changed = true;
      }
    }
    // Nouveau tableau seulement si nécessaire : les getters d'options restent stables entre deux détections.
    if (changed) {
      this.known = sortByLabel(next, alphaCentreLabel);
    }
  }
}
