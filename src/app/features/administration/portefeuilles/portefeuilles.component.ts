import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, Inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MENU_FEATURES } from '@core/config/menu-rbac.config';
import { canViewMenuFeature } from '@core/rbac/menu-rbac.util';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import { formatHttpError } from '@core/utils/http-error.util';
import { AuthService } from '@services/auth.service';
import { MenaLoadingComponent } from '@shared/mena-loading/mena-loading.component';
import { MenaPaginationComponent } from '@shared/mena-pagination/mena-pagination.component';
import { MenaSearchableSelectComponent } from '@shared/mena-searchable-select/mena-searchable-select.component';
import type { MenaSelectOption } from '@shared/mena-searchable-select/mena-select-options.util';
import { MenaToolbarButtonComponent } from '@shared/mena-toolbar-button/mena-toolbar-button.component';
import { map, Observable } from 'rxjs';

export type PortefeuillePersonne = {
  login: string;
  libelle: string;
  actif: boolean | null;
  role: string | null;
  nbCentres: number;
  conseillerDeLIep?: boolean;
};

export type PortefeuilleOverview = {
  idIep: number;
  nomIep: string;
  nonAttribues: number;
  auteurs: PortefeuillePersonne[];
  conseillers: PortefeuillePersonne[];
};

export type PortefeuilleCentre = {
  idCentre: number;
  codeCentre: string | null;
  libelle: string | null;
  type: string;
  localite: string | null;
};

export type PortefeuilleApercu = {
  nbCentres: number;
  centresParType: Record<string, number>;
  nbSaisies: number;
  centresRestantsSource: number;
  sourceDesactivee?: boolean;
};

export type PortefeuilleJournalLigne = {
  id: number;
  dateTransfert: string;
  nomIep: string;
  sourceLibelle: string;
  cibleLibelle: string;
  effectueParLibelle: string;
  nbCentres: number;
  nbSaisies: number;
  sourceDesactivee: boolean;
  commentaire: string | null;
};

type IepOption = { id: number; nomIep: string; nomDrena: string | null };

/** Valeur « source » représentant les centres non attribués. */
export const NON_ATTRIBUES = '';

const CENTRES_PAGE_SIZE = 50;

/**
 * Portefeuilles conseillers : attribution des centres non attribués et transfert du portefeuille d'un conseiller
 * à un autre (remplacement). Accès : permission ADMIN_PORTEFEUILLES (LIRE ; MODIFIER pour transférer).
 */
@Component({
  selector: 'app-portefeuilles',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MenaLoadingComponent,
    MenaPaginationComponent,
    MenaSearchableSelectComponent,
    MenaToolbarButtonComponent,
  ],
  templateUrl: './portefeuilles.component.html',
})
export class PortefeuillesComponent implements OnInit {
  readonly NON_ATTRIBUES = NON_ATTRIBUES;
  readonly centresSize = CENTRES_PAGE_SIZE;

  idIep: number | null = null;
  iepLabel: string | null = null;
  overview: PortefeuilleOverview | null = null;
  journal: PortefeuilleJournalLigne[] = [];
  journalTotal = 0;
  journalPage = 0;
  journalSize = 10;
  journalLoading = false;
  loading = false;
  errorMessage: string | null = null;
  successMessage: string | null = null;

  /** Transfert en préparation (null : aucun panneau ouvert). */
  source: string | null = null;
  cible: string | null = null;
  mode: 'tout' | 'selection' = 'tout';
  desactiverSource = false;
  commentaire = '';
  centres: PortefeuilleCentre[] = [];
  centresTotal = 0;
  centresPage = 0;
  centresQuery = '';
  centresLoading = false;
  readonly selection = new Set<number>();
  apercu: PortefeuilleApercu | null = null;
  working = false;

  private iepOptionsCache: MenaSelectOption[] = [];

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
  ) {}

  ngOnInit(): void {
    // Un utilisateur limité à une seule IEP (coordonnateur) arrive directement sur la sienne.
    this.fetchIeps('').subscribe((opts) => {
      this.iepOptionsCache = opts;
      if (opts.length === 1) {
        this.selectIep(Number(opts[0].value));
      }
    });
  }

  get canModify(): boolean {
    return canViewMenuFeature(this.auth, MENU_FEATURES.ADMIN_PORTEFEUILLES, 'MODIFIER');
  }

  get canDeactivate(): boolean {
    return canViewMenuFeature(this.auth, MENU_FEATURES.ADMIN_UTILISATEURS, 'MODIFIER');
  }

  get iepOptions(): MenaSelectOption[] {
    return this.iepOptionsCache;
  }

  readonly searchIeps = (q: string): Observable<MenaSelectOption[]> => this.fetchIeps(q);

  private fetchIeps(q: string): Observable<MenaSelectOption[]> {
    const params = q ? new HttpParams({ fromObject: { q } }) : undefined;
    return this.http.get<IepOption[]>(`${this.apiBaseUrl}/api/portefeuilles/ieps`, { params }).pipe(
      map((rows) =>
        rows.map((i) => ({ value: i.id, label: i.nomDrena ? `${i.nomIep} — ${i.nomDrena}` : i.nomIep })),
      ),
    );
  }

  selectIep(id: number | null): void {
    this.idIep = id;
    this.iepLabel = this.iepOptionsCache.find((o) => o.value === id)?.label ?? null;
    this.closeTransfer();
    this.successMessage = null;
    this.reload();
  }

  reload(): void {
    if (this.idIep == null) {
      this.overview = null;
      this.journal = [];
      this.journalTotal = 0;
      return;
    }
    this.loading = true;
    this.errorMessage = null;
    const id = this.idIep;
    this.http.get<PortefeuilleOverview>(`${this.apiBaseUrl}/api/portefeuilles/${id}`).subscribe({
      next: (o) => {
        this.overview = o;
        this.iepLabel = this.iepLabel ?? o.nomIep;
        this.loading = false;
      },
      error: (e) => {
        this.errorMessage = formatHttpError(e, 'Chargement des portefeuilles impossible.');
        this.loading = false;
      },
    });
    this.loadJournal(0);
  }

  loadJournal(page: number): void {
    if (this.idIep == null) {
      return;
    }
    this.journalLoading = true;
    this.http
      .get<{ content: PortefeuilleJournalLigne[]; totalElements: number }>(`${this.apiBaseUrl}/api/portefeuilles/journal`, {
        params: new HttpParams({
          fromObject: { idIep: String(this.idIep), page: String(page), size: String(this.journalSize) },
        }),
      })
      .subscribe({
        next: (r) => {
          this.journal = r.content ?? [];
          this.journalTotal = r.totalElements ?? 0;
          this.journalPage = page;
          this.journalLoading = false;
        },
        error: () => {
          this.journal = [];
          this.journalTotal = 0;
          this.journalLoading = false;
        },
      });
  }

  onJournalSizeChange(size: number): void {
    this.journalSize = size;
    this.loadJournal(0);
  }

  // ------------------------------------------------------------- transfert

  get sourceLibelle(): string {
    if (this.source === NON_ATTRIBUES) {
      return 'Centres non attribués';
    }
    return this.overview?.auteurs.find((a) => a.login === this.source)?.libelle ?? this.source ?? '';
  }

  get sourceTotal(): number {
    if (this.source === NON_ATTRIBUES) {
      return this.overview?.nonAttribues ?? 0;
    }
    return this.overview?.auteurs.find((a) => a.login === this.source)?.nbCentres ?? 0;
  }

  /** Conseillers actifs de l'IEP pouvant recevoir le portefeuille (hors titulaire actuel). */
  get cibles(): PortefeuillePersonne[] {
    return (this.overview?.conseillers ?? []).filter((c) => c.login.toLowerCase() !== (this.source ?? '').toLowerCase());
  }

  openTransfer(source: string): void {
    this.source = source;
    this.cible = null;
    this.mode = 'tout';
    this.desactiverSource = false;
    this.commentaire = '';
    this.selection.clear();
    this.apercu = null;
    this.successMessage = null;
    this.errorMessage = null;
    this.centresQuery = '';
    this.loadCentres(0);
  }

  closeTransfer(): void {
    this.source = null;
    this.apercu = null;
    this.selection.clear();
    this.centres = [];
  }

  onModeChange(): void {
    this.apercu = null;
    if (this.mode === 'selection') {
      this.desactiverSource = false;
    }
  }

  loadCentres(page: number): void {
    if (this.idIep == null || this.source == null) {
      return;
    }
    this.centresLoading = true;
    const params: Record<string, string> = {
      source: this.source,
      page: String(page),
      size: String(CENTRES_PAGE_SIZE),
    };
    if (this.centresQuery.trim()) {
      params['q'] = this.centresQuery.trim();
    }
    this.http
      .get<{ content: PortefeuilleCentre[]; totalElements: number }>(
        `${this.apiBaseUrl}/api/portefeuilles/${this.idIep}/centres`,
        { params: new HttpParams({ fromObject: params }) },
      )
      .subscribe({
        next: (r) => {
          this.centres = r.content;
          this.centresTotal = r.totalElements;
          this.centresPage = page;
          this.centresLoading = false;
        },
        error: (e) => {
          this.errorMessage = formatHttpError(e, 'Chargement des centres impossible.');
          this.centresLoading = false;
        },
      });
  }


  toggleCentre(id: number, checked: boolean): void {
    if (checked) {
      this.selection.add(id);
    } else {
      this.selection.delete(id);
    }
    this.apercu = null;
  }

  togglePage(checked: boolean): void {
    for (const c of this.centres) {
      this.toggleCentre(c.idCentre, checked);
    }
  }

  get pageAllSelected(): boolean {
    return this.centres.length > 0 && this.centres.every((c) => this.selection.has(c.idCentre));
  }

  get canPreview(): boolean {
    return (
      this.canModify &&
      !this.working &&
      !!this.cible &&
      this.source != null &&
      (this.mode === 'tout' ? this.sourceTotal > 0 : this.selection.size > 0)
    );
  }

  private payload(): Record<string, unknown> {
    return {
      idIep: this.idIep,
      source: this.source || null,
      cible: this.cible,
      centreIds: this.mode === 'selection' ? [...this.selection] : [],
      desactiverSource: this.mode === 'tout' && this.desactiverSource,
      commentaire: this.commentaire.trim() || null,
    };
  }

  preview(): void {
    if (!this.canPreview) {
      return;
    }
    this.working = true;
    this.errorMessage = null;
    this.http.post<PortefeuilleApercu>(`${this.apiBaseUrl}/api/portefeuilles/apercu`, this.payload()).subscribe({
      next: (a) => {
        this.apercu = a;
        this.working = false;
      },
      error: (e) => {
        this.errorMessage = formatHttpError(e, 'Aperçu impossible.');
        this.working = false;
      },
    });
  }

  get cibleLibelle(): string {
    return this.cibles.find((c) => c.login === this.cible)?.libelle ?? this.cible ?? '';
  }

  typesResume(a: PortefeuilleApercu): string {
    return Object.entries(a.centresParType ?? {})
      .map(([type, n]) => `${n} ${type}`)
      .join(', ');
  }

  confirmTransfer(): void {
    if (!this.apercu || this.working) {
      return;
    }
    this.working = true;
    this.errorMessage = null;
    this.http.post<PortefeuilleApercu>(`${this.apiBaseUrl}/api/portefeuilles/transfert`, this.payload()).subscribe({
      next: (r) => {
        this.working = false;
        const source = this.sourceLibelle;
        this.successMessage =
          `${r.nbCentres} centre(s) et ${r.nbSaisies} saisie(s) en cours transférés de « ${source} » à « ${this.cibleLibelle} ».` +
          (r.sourceDesactivee ? ' Le compte de l’ancien titulaire a été désactivé.' : '');
        this.closeTransfer();
        this.reload();
      },
      error: (e) => {
        this.errorMessage = formatHttpError(e, 'Transfert impossible.');
        this.working = false;
        this.apercu = null;
      },
    });
  }
}
