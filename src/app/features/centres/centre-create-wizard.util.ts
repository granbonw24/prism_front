import { HttpClient, HttpParams } from '@angular/common/http';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { Observable, map, of, tap } from 'rxjs';
import { PromoteurOption, promoteurDetailsFromApi, refOptionLabel } from '@models/centre';

export type CentrePageMode = 'list' | 'create';

export type WizardSavedFiche = {
  idCentre: number | null;
  codeCentre: string | null;
  libelle: string | null;
};

export function centrePageModeFromRoute(data: Record<string, unknown> | undefined): CentrePageMode {
  return data?.['mode'] === 'create' ? 'create' : 'list';
}

/** Extrait code / libellé depuis la réponse POST createFull. */
export function wizardSavedFicheFromCreateResponse(body: unknown): WizardSavedFiche {
  const x = (body ?? {}) as Record<string, unknown>;
  const idRaw = x['idCentre'] ?? x['id'];
  let idCentre: number | null = null;
  if (typeof idRaw === 'number' && Number.isFinite(idRaw)) {
    idCentre = idRaw;
  } else if (idRaw != null && String(idRaw).trim() !== '') {
    const n = Number(idRaw);
    if (Number.isFinite(n)) idCentre = n;
  }
  const libelle =
    (x['libelle'] as string | undefined) ??
    (x['libelleAlpha'] as string | undefined) ??
    (x['libelleCec'] as string | undefined) ??
    (x['libellleCp'] as string | undefined) ??
    (x['libelleSie'] as string | undefined) ??
    null;
  return {
    idCentre,
    codeCentre: (x['codeCentre'] as string | undefined)?.trim() || null,
    libelle: libelle?.trim() || null,
  };
}

export function printCentreIdentificationFiche(elementId: string): void {
  const root = document.getElementById(elementId);
  if (!root || typeof window.print !== 'function') {
    return;
  }
  root.classList.add('is-printing');
  window.print();
  window.setTimeout(() => root.classList.remove('is-printing'), 0);
}

export function fetchPromoteurOptionDetails(
  http: HttpClient,
  apiBaseUrl: string,
  promoteurs: PromoteurOption[],
  id: number | null,
): Observable<PromoteurOption | null> {
  if (id == null) {
    return of(null);
  }
  const cached = promoteurs.find((p) => p.id === id);
  if (cached?.details?.personnePhysique || cached?.details?.personneMorale) {
    return of(cached);
  }
  return http.get<Record<string, unknown>>(`${apiBaseUrl}/api/promoteur/${id}`).pipe(
    map((row) => {
      const details = promoteurDetailsFromApi(row);
      const option: PromoteurOption = {
        id,
        code: details?.codePromoteur ?? (row['codePromoteur'] as string | undefined),
        libelle: details?.libellePromoteur ?? (row['libellePromoteur'] as string | undefined),
        details,
      };
      return option;
    }),
    tap((option) => {
      if (!option) return;
      const idx = promoteurs.findIndex((p) => p.id === id);
      if (idx >= 0) {
        promoteurs[idx] = { ...promoteurs[idx], ...option, details: option.details ?? promoteurs[idx].details };
      } else {
        promoteurs.push(option);
      }
    }),
  );
}

export function promoteurRecapHeadline(option: PromoteurOption | null): string {
  if (!option) return '—';
  return refOptionLabel(option);
}

export function displayOrDash(value: string | null | undefined): string {
  const v = value?.trim();
  return v ? v : '—';
}

/** Affiche une date au format J/M/A (ex. 15/7/2026). */
export function formatDateFr(value: string | Date | null | undefined): string {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return `${value.getDate()}/${value.getMonth() + 1}/${value.getFullYear()}`;
  }
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return `${Number(iso[3])}/${Number(iso[2])}/${iso[1]}`;
  }
  const parsed = new Date(raw.includes('T') ? raw : `${raw}T00:00:00`);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getDate()}/${parsed.getMonth() + 1}/${parsed.getFullYear()}`;
  }
  return raw;
}

/** Libellé campagne : « début → fin » au format J/M/A. */
export function formatCampagnePeriodLabel(
  debut?: string | null,
  fin?: string | null,
): string | undefined {
  const a = formatDateFr(debut);
  const b = formatDateFr(fin);
  if (a && b) return `${a} → ${b}`;
  return a || b || undefined;
}

/** Promoteur de l'API (liste ou page) vers l'option de sélection. */
export function promoteurOptionFromApi(x: Record<string, unknown>): PromoteurOption {
  return {
    id: Number(x['id'] ?? x['idPromoteur']),
    code: (x['codePromoteur'] as string | undefined) ?? undefined,
    libelle: (x['libellePromoteur'] as string | undefined) ?? undefined,
    details: promoteurDetailsFromApi(x),
  };
}

/** Nombre de promoteurs proposés par recherche. */
export const PROMOTEUR_SEARCH_SIZE = 20;

/**
 * Recherche serveur des promoteurs (nom, code) : remplace le téléchargement de tout le référentiel (plusieurs
 * milliers de lignes). Les résultats sont ajoutés à {@code known} (libellés du récapitulatif, détails).
 */
export function searchPromoteurOptions(
  http: HttpClient,
  apiBaseUrl: string,
  known: PromoteurOption[],
  q: string,
): Observable<PromoteurOption[]> {
  const params = new HttpParams({
    fromObject: { page: '0', size: String(PROMOTEUR_SEARCH_SIZE), sort: 'libellePromoteur,asc', ...(q ? { q } : {}) },
  });
  return http.get<unknown>(`${apiBaseUrl}/api/promoteur/paged`, { params }).pipe(
    map((body) => (unwrapListBody(body) as Record<string, unknown>[]).map(promoteurOptionFromApi)),
    tap((found) => {
      for (const o of found) {
        const idx = known.findIndex((p) => p.id === o.id);
        if (idx >= 0) known[idx] = { ...known[idx], ...o };
        else known.push(o);
      }
    }),
  );
}
