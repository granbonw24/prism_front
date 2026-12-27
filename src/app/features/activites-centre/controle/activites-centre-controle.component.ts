import { ClientPager } from '@shared/mena-pagination/client-pager';
import { MenaPaginationComponent } from '@shared/mena-pagination/mena-pagination.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import { formatHttpError } from '@core/utils/http-error.util';
import { ActivatedRoute, Router } from '@angular/router';
import { Component, Inject, OnInit } from '@angular/core';
import {
  clearWorkflowDeepLinkQueryParams,
  readWorkflowDeepLinkRecordId,
  readWorkflowDeepLinkTab,
} from '@core/workflow/workflow-deep-link.util';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { AuthService } from '@services/auth.service';
import {
  auteurColumnCount,
  canSeeCentralValidateur,
  canSeeConseillerAuteur,
  canSeeCoordonnateurAuteur,
  canSeeSuperviseurValidateur,
} from '@core/saisie/saisie-auteur-visibility.util';
import {
  validateurCentralDisplayName,
  validateurCoordDisplayName,
  validateurSupDisplayName,
} from '@core/saisie/saisie-validateur.util';
import { conseillerDisplayName } from '@models/centre';
import { MenaWorkflowQueueToolbarComponent } from '@shared/mena-workflow-queue-toolbar/mena-workflow-queue-toolbar.component';
import {
  collectConseillerFilterOptions,
  readWorkflowQueueTab,
  resolveRowConseillerLogin,
  rowMatchesWorkflowTab,
  workflowDecisionTooltip as decisionTooltip,
  type WorkflowQueueTab,
} from '@core/workflow/workflow-queue.util';
import {
  canActAsCurrentWorkflowValidator,
  workflowDecisionFeature,
} from '@core/workflow/workflow-validator-gate.util';
import {
  actsAsWorkflowValidator,
  canShowWorkflowMutatingActions,
  isSubordinateWorkflowEditable,
} from '@core/workflow/workflow-row-actions.util';
import {
  workflowStatusBadgeClass,
  workflowStatusLabel,
} from '@core/workflow/workflow-status-display.util';

import {
  menaActivitesRefOptions,
  menaActivitesRefOptionsWithAll,
  sortActivitesRefs,
} from '@features/activites-centre/activites-centre-select.util';
import { MenaRowActionButtonComponent } from '@shared/mena-row-action-button/mena-row-action-button.component';
import { MenaLoadingComponent } from '@shared/mena-loading/mena-loading.component';
import { MenaSearchableSelectComponent } from '@shared/mena-searchable-select/mena-searchable-select.component';
import { MenaContextDashboardComponent } from '@shared/mena-context-dashboard/mena-context-dashboard.component';
import { MenaSaisieWorkflowHistoryModalComponent } from '@shared/mena-saisie-workflow-history-modal/mena-saisie-workflow-history-modal.component';
import { AlphaCentreLookup } from '../alpha-centre-lookup';
import { sortByLabel, toMenaSelectOptions } from '@shared/mena-searchable-select/mena-select-options.util';
import { confirmEditOfOtherAuthor } from '@core/workflow/other-author-edit-confirm.util';

type Ref = {
  id?: number | null;
  code?: string | null;
  libelle?: string | null;
  codeNiveauAlpha?: string | null;
  libelleNiveauAlpha?: string | null;
  alpha?: Ref | null;
};

type AlphaOption = {
  idCentre?: number | null;
  id?: number | null;
  codeCentre?: string | null;
  code?: string | null;
  libelle?: string | null;
};

type HoraireRow = {
  id?: number | null;
  jourSemaine?: string | null;
  heureDebut?: string | null;
  heureFin?: string | null;
};

type KitRow = {
  id?: number | null;
  manuel?: Ref | null;
  nombreKit?: number | null;
  precisionAutre?: string | null;
};

type ControleRow = {
  id?: number | null;
  alpha?: Ref | null;
  periodeActivite?: Ref | null;
  niveauAlpha?: Ref | null;
  dateDemarrageAppren?: string | null;
  conformiteProgramme?: boolean | null;
  commentaire?: string | null;
  valideeCoordonnateur?: boolean | null;
  valideeSuperviseur?: boolean | null;
  valideeCentrale?: boolean | null;
  horairesFormation?: HoraireRow[] | null;
  kitsManuels?: KitRow[] | null;
  workflowStatut?: string | null;
  workflowStatutLibelle?: string | null;
  workflowDecidePar?: string | null;
  workflowEditable?: boolean | null;
  workflowMotifRejet?: string | null;
  workflowCommentaireRetour?: string | null;
  conseillerNom?: string | null;
  enregistrePar?: string | null;
  valideCoordNom?: string | null;
  workflowValideCoordPar?: string | null;
  valideSupNom?: string | null;
  workflowValideSupPar?: string | null;
  valideCentralNom?: string | null;
  workflowValideCentralPar?: string | null;
};

const WORKFLOW_RESOURCE = '/api/controle';
const WORKFLOW_FEATURE = 'ACTIVITES_CENTRE_CONTROLE';

type WorkflowDecisionAction = 'rejeter' | 'retourner';

type HoraireForm = {
  jourSemaine: string;
  label: string;
  selected: boolean;
  heureDebut: string;
  heureFin: string;
};

type KitForm = {
  idManuel: number | null;
  nombreKit: number | null;
  precisionAutre: string;
};

type ControleForm = {
  idAlpha: number | null;
  idPeriodeActivite: number | null;
  dateDemarrageAppren: string;
  idNiveauAlpha: number | null;
  conformiteProgramme: boolean | null;
  commentaire: string;
  horairesFormation: HoraireForm[];
  kitsManuels: KitForm[];
};

const DAYS: Array<{ value: string; label: string }> = [
  { value: 'LUNDI', label: 'Lundi' },
  { value: 'MARDI', label: 'Mardi' },
  { value: 'MERCREDI', label: 'Mercredi' },
  { value: 'JEUDI', label: 'Jeudi' },
  { value: 'VENDREDI', label: 'Vendredi' },
  { value: 'SAMEDI', label: 'Samedi' },
  { value: 'DIMANCHE', label: 'Dimanche' },
];

@Component({
  selector: 'app-activites-centre-controle',
  standalone: true,
  imports: [
    MenaLoadingComponent,
    MenaPaginationComponent,
    CommonModule,
    FormsModule,
    MenaRowActionButtonComponent,
    MenaSearchableSelectComponent,
    MenaWorkflowQueueToolbarComponent,
    MenaContextDashboardComponent,
    MenaSaisieWorkflowHistoryModalComponent,
  ],
  templateUrl: './activites-centre-controle.component.html',
  styleUrl: './activites-centre-controle.component.css',
})
export class ActivitesCentreControleComponent implements OnInit {
  rows: ControleRow[] = [];
  /** Centres Alpha connus (fiches chargées, recherches, lien direct) : plus de téléchargement complet. */
  readonly alphaLookup: AlphaCentreLookup;

  get alphas(): AlphaOption[] {
    return this.alphaLookup.known as AlphaOption[];
  }
  periodes: Ref[] = [];
  niveaux: Ref[] = [];
  manuels: Ref[] = [];

  loading = false;
  saving = false;
  validatingId: number | null = null;
  workflowSubmittingId: number | null = null;
  workflowDecisionOpen = false;
  workflowDecisionAction: WorkflowDecisionAction | null = null;
  workflowDecisionTarget: ControleRow | null = null;
  workflowDecisionText = '';
  workflowDecisionError: string | null = null;
  errorMessage: string | null = null;
  successMessage: string | null = null;
  searchText = '';
  filterAlphaId: number | '' = '';
  filterPeriodeId: number | '' = '';
  workflowQueueTab: WorkflowQueueTab = 'ACTION';
  workflowFilterConseiller = '';

  formOpen = false;
  formMode: 'create' | 'edit' = 'create';
  editingId: number | null = null;
  editingRow: ControleRow | null = null;
  historyOpen = false;
  historyRecordId: number | null = null;
  form: ControleForm = this.emptyForm();
  private workflowDeepLinkPending = true;

  constructor(
    private readonly http: HttpClient,
    readonly auth: AuthService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
  ) {
    this.alphaLookup = new AlphaCentreLookup(http, apiBaseUrl);
  }

  get workflowConseillerFilterOptions() {
    return collectConseillerFilterOptions(this.rows as Record<string, unknown>[]);
  }

  get workflowCentreFilterOptions(): Array<{ value: number | ''; label: string }> {
    return [
      { value: '', label: 'Tous les centres' },
      ...this.alphas
        .map((a) => ({
          value: this.alphaOptionValue(a) ?? ('' as const),
          label: this.alphaOptionLabel(a),
        }))
        .filter((o) => o.value !== ''),
    ];
  }

  ngOnInit(): void {
    this.reload();
  }

  get canCreate(): boolean {
    return this.auth.hasPermission('ACTIVITES_CENTRE_CONTROLE:CREER');
  }

  get canEdit(): boolean {
    return this.auth.hasPermission('ACTIVITES_CENTRE_CONTROLE:MODIFIER');
  }

  get canValidate(): boolean {
    return this.auth.hasPermission('ACTIVITES_CENTRE_CONTROLE:VALIDER');
  }

  get showConseillerAuteur(): boolean {
    return canSeeConseillerAuteur(this.auth.currentSession?.roles);
  }

  get showCoordonnateurAuteur(): boolean {
    return canSeeCoordonnateurAuteur(this.auth.currentSession?.roles);
  }

  get showSuperviseurValidateur(): boolean {
    return canSeeSuperviseurValidateur(this.auth.currentSession?.roles);
  }

  get showCentralValidateur(): boolean {
    return canSeeCentralValidateur(this.auth.currentSession?.roles);
  }

  get listTableColspan(): number {
    return 11 + auteurColumnCount(this.auth.currentSession?.roles);
  }

  conseillerLabel(row: ControleRow): string {
    return conseillerDisplayName(row);
  }

  coordonnateurLabel(row: ControleRow): string {
    return validateurCoordDisplayName(row);
  }

  superviseurLabel(row: ControleRow): string {
    return validateurSupDisplayName(row);
  }

  centralLabel(row: ControleRow): string {
    return validateurCentralDisplayName(row);
  }

  /** Pagination de la liste (côté navigateur, après filtrage). */
  readonly listPager = new ClientPager(20);

  get filteredRows(): ControleRow[] {
    const q = this.searchText.trim().toLowerCase();
    return this.rows.filter((row) => {
      const alphaId = row.alpha?.id ?? null;
      if (this.filterAlphaId !== '' && alphaId !== this.filterAlphaId) {
        return false;
      }
      const periodeId = row.periodeActivite?.id ?? null;
      if (this.filterPeriodeId !== '' && periodeId !== this.filterPeriodeId) {
        return false;
      }
      const tab = readWorkflowQueueTab(row as Record<string, unknown>);
      if (tab && !rowMatchesWorkflowTab(row as Record<string, unknown>, this.workflowQueueTab)) {
        return false;
      }
      if (this.workflowFilterConseiller) {
        const login = resolveRowConseillerLogin(row as Record<string, unknown>);
        if (login !== this.workflowFilterConseiller) {
          return false;
        }
      }
      if (!q) {
        return true;
      }
      return [
        row.id,
        this.alphaLabel(row),
        this.conseillerLabel(row),
        this.coordonnateurLabel(row),
        this.superviseurLabel(row),
        this.centralLabel(row),
        row.niveauAlpha?.code ?? row.niveauAlpha?.codeNiveauAlpha,
        row.niveauAlpha?.libelle ?? row.niveauAlpha?.libelleNiveauAlpha,
        row.dateDemarrageAppren,
        this.refLabel(row.periodeActivite),
        this.conformiteLabel(row.conformiteProgramme),
        this.horairesLabel(row),
        this.kitsLabel(row),
      ]
        .filter((v) => v != null)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }

  reload(): void {
    this.loading = true;
    this.errorMessage = null;
    forkJoin({
      controles: this.http.get<unknown>(`${this.apiBaseUrl}/api/controle`),
      periodes: this.http.get<unknown>(`${this.apiBaseUrl}/api/PeriodeActivites`),
      niveaux: this.http.get<unknown>(`${this.apiBaseUrl}/api/niveaualpha`),
      manuels: this.http.get<unknown>(`${this.apiBaseUrl}/api/manuels`),
    }).subscribe({
      next: ({ controles, periodes, niveaux, manuels }) => {
        this.rows = unwrapListBody(controles) as ControleRow[];
        this.alphaLookup.rememberFromRows(this.rows.map((r) => r.alpha));
        this.periodes = sortActivitesRefs(unwrapListBody(periodes) as Ref[]);
        this.niveaux = sortActivitesRefs(unwrapListBody(niveaux) as Ref[]);
        this.manuels = sortActivitesRefs(unwrapListBody(manuels) as Ref[]);
        this.loading = false;
        this.loadWorkflowStatuses();
      },
      error: (err: HttpErrorResponse) => {
        this.loading = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  openCreate(): void {
    this.formMode = 'create';
    this.editingId = null;
    this.editingRow = null;
    this.form = this.emptyForm();
    if (this.filterAlphaId !== '') {
      this.form.idAlpha = this.filterAlphaId;
    }
    this.formOpen = true;
    this.errorMessage = null;
    this.successMessage = null;
  }

  openEdit(row: ControleRow): void {
    if (!this.canEdit || this.isLocked(row)) return;
    if (!confirmEditOfOtherAuthor(this.auth, row as unknown as Record<string, unknown>)) return;
    this.formMode = 'edit';
    this.editingId = row.id ?? null;
    this.editingRow = row;
    this.form = this.formFromRow(row);
    this.formOpen = true;
    this.errorMessage = null;
    this.successMessage = null;
  }

  closeForm(): void {
    this.formOpen = false;
    this.saving = false;
    this.editingRow = null;
  }

  openHistory(recordId: number | null): void {
    if (recordId == null) {
      return;
    }
    this.historyRecordId = recordId;
    this.historyOpen = true;
  }

  closeHistory(): void {
    this.historyOpen = false;
    this.historyRecordId = null;
  }

  addKit(): void {
    this.form.kitsManuels.push({ idManuel: null, nombreKit: null, precisionAutre: '' });
  }

  removeKit(index: number): void {
    this.form.kitsManuels.splice(index, 1);
  }

  save(): void {
    const payload = this.toPayload();
    if (!payload.idAlpha) {
      this.errorMessage = 'Le centre Alpha est obligatoire.';
      return;
    }
    if (!payload.dateDemarrageAppren) {
      this.errorMessage = 'La date de démarrage est obligatoire.';
      return;
    }
    if (!payload.idNiveauAlpha) {
      this.errorMessage = 'Le niveau est obligatoire.';
      return;
    }
    if (!payload.idPeriodeActivite) {
      this.errorMessage = 'La période d’activité est obligatoire.';
      return;
    }
    if (!payload.horairesFormation.length) {
      this.errorMessage = 'Au moins un jour de formation doit être défini.';
      return;
    }
    if (!payload.kitsManuels.length) {
      this.errorMessage = 'Au moins un manuel doit être renseigné dans les kits.';
      return;
    }

    this.saving = true;
    this.errorMessage = null;
    const request =
      this.formMode === 'edit' && this.editingId != null
        ? this.http.put<ControleRow>(`${this.apiBaseUrl}/api/controle/${this.editingId}`, payload)
        : this.http.post<ControleRow>(`${this.apiBaseUrl}/api/controle`, payload);

    request.subscribe({
      next: (body) => {
        this.saving = false;
        this.formOpen = false;
        this.successMessage = this.formMode === 'edit' ? 'Contrôle modifié.' : 'Contrôle enregistré.';
        if (this.formMode === 'create' && body?.id != null) {
          const newId = Number(body.id);
          if (!Number.isNaN(newId)) {
            this.claimWorkflowThenReload(newId);
            return;
          }
        }
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  deleteRow(row: ControleRow): void {
    if (!this.canEdit || row.id == null || this.isLocked(row)) return;
    const ok = window.confirm(`Supprimer le contrôle ${row.id} ?`);
    if (!ok) return;
    this.http.delete(`${this.apiBaseUrl}/api/controle/${row.id}`).subscribe({
      next: () => {
        this.successMessage = 'Contrôle supprimé.';
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.errorMessage = this.httpError(err);
      },
    });
  }

  validateRow(row: ControleRow): void {
    const step = this.nextValidationStep(row);
    if (row.id == null || step == null || this.validatingId != null) return;
    if (step === 'valider-coordonnateur' && this.readWorkflowStatut(row) !== 'SOUMIS') {
      this.errorMessage =
        'Le conseiller doit d’abord soumettre la ligne pour validation (bouton Soumettre).';
      return;
    }
    this.validatingId = row.id;
    this.errorMessage = null;
    this.http.put(`${this.apiBaseUrl}/api/controle/${row.id}/${step}`, {}).subscribe({
      next: () => {
        this.validatingId = null;
        this.successMessage = 'Validation effectuée.';
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.validatingId = null;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  onWorkflowQueueTabChange(tab: WorkflowQueueTab): void {
    this.workflowQueueTab = tab;
  }

  onWorkflowCentreFilterChange(centreId: number | ''): void {
    this.filterAlphaId = centreId;
  }

  clearFilters(): void {
    this.searchText = '';
    this.filterAlphaId = '';
    this.filterPeriodeId = '';
    this.workflowFilterConseiller = '';
  }

  alphaOptionValue(alpha: AlphaOption): number | '' {
    return alpha.idCentre ?? alpha.id ?? '';
  }

  alphaOptionId(alpha: AlphaOption): number | null {
    return alpha.idCentre ?? alpha.id ?? null;
  }

  alphaOptionLabel(alpha: AlphaOption): string {
    return alpha.libelle?.trim() || `Centre #${this.alphaOptionId(alpha) ?? '—'}`;
  }

  refLabel(ref: Ref | null | undefined): string {
    if (!ref) return '-';
    const code = ref.code ?? ref.codeNiveauAlpha;
    const libelle = ref.libelle ?? ref.libelleNiveauAlpha;
    return [code, libelle].filter(Boolean).join(' — ') || `#${ref.id ?? ''}`;
  }

  niveauxForSelectedAlpha(): Ref[] {
    return this.niveaux;
  }

  menaAlphaFilterOptions() {
    return menaActivitesRefOptionsWithAll(
      this.alphas,
      (a) => this.alphaOptionValue(a as AlphaOption),
      'Tous',
      '',
    );
  }

  menaPeriodeFilterOptions() {
    return menaActivitesRefOptionsWithAll(this.periodes, (p) => p.id ?? '', 'Toutes', '');
  }

  menaAlphaFormOptions() {
    return toMenaSelectOptions(this.alphas, (a) => this.alphaOptionId(a), (a) => this.alphaOptionLabel(a));
  }

  menaPeriodeFormOptions() {
    return menaActivitesRefOptions(this.periodes, (p) => p.id ?? null);
  }

  menaNiveauFormOptions() {
    return menaActivitesRefOptions(this.niveauxForSelectedAlpha(), (n) => n.id ?? null);
  }

  menaManuelOptions() {
    return menaActivitesRefOptions(this.manuels, (m) => m.id ?? null);
  }

  kitIsAutreManuel(kit: KitForm): boolean {
    if (kit.idManuel == null) {
      return false;
    }
    const manuel = this.manuels.find((m) => m.id === kit.idManuel);
    if (!manuel) {
      return false;
    }
    const text = `${manuel.code ?? ''} ${manuel.libelle ?? ''}`.toLowerCase();
    return /\bautre\b/.test(text);
  }

  alphaLabel(row: ControleRow): string {
    return this.refLabel(row.alpha);
  }

  conformiteLabel(value: boolean | null | undefined): string {
    if (value === true) return 'Oui';
    if (value === false) return 'Non';
    return '-';
  }

  workflowDecisionTooltip(row: ControleRow): string {
    return decisionTooltip(row, this.validationLabel(row));
  }

  validationLabel(row: ControleRow): string {
    return workflowStatusLabel(row, {
      username: this.auth.currentSession?.username,
      validatorView: actsAsWorkflowValidator(this.auth.currentSession),
    });
  }

  validationClass(row: ControleRow): string {
    return workflowStatusBadgeClass(row, {
      username: this.auth.currentSession?.username,
      validatorView: actsAsWorkflowValidator(this.auth.currentSession),
    });
  }

  isLocked(row: ControleRow): boolean {
    if (!this.canMutateRow(row)) {
      return true;
    }
    if (isSubordinateWorkflowEditable(row as Record<string, unknown>)) {
      return false;
    }
    if (Boolean(row.valideeCoordonnateur || row.valideeSuperviseur || row.valideeCentrale)) {
      return true;
    }
    return this.isTransversalWorkflowLocked(row);
  }

  canSubmitWorkflow(row: ControleRow): boolean {
    if (!this.canMutateRow(row)) return false;
    if (row.id == null || this.workflowSubmittingId != null) return false;
    if (!this.auth.hasPermission(`${WORKFLOW_FEATURE}:MODIFIER`)) return false;
    const st = this.readWorkflowStatut(row);
    return st === 'BROUILLON' || st === 'RETOURNE';
  }

  submitWorkflow(row: ControleRow): void {
    const id = row.id;
    if (id == null || this.workflowSubmittingId != null) return;
    this.workflowSubmittingId = id;
    this.errorMessage = null;
    this.http
      .put<unknown>(`${this.apiBaseUrl}/api/saisie-workflows/soumettre`, {}, {
        params: {
          resource: WORKFLOW_RESOURCE,
          recordId: String(id),
          feature: WORKFLOW_FEATURE,
        },
      })
      .subscribe({
        next: () => {
          this.workflowSubmittingId = null;
          this.successMessage = 'Donnée soumise pour validation.';
          this.reload();
        },
        error: (err: unknown) => {
          this.workflowSubmittingId = null;
          this.errorMessage = formatHttpError(err, 'Soumission refusée.');
        },
      });
  }

  canValidateRow(row: ControleRow): boolean {
    return this.canMutateRow(row) && this.nextValidationStep(row) !== null;
  }

  canRejectOrReturnWorkflow(row: ControleRow): boolean {
    if (!this.canMutateRow(row)) {
      return false;
    }
    if (row.id == null || this.workflowSubmittingId != null) {
      return false;
    }
    const status = this.readWorkflowStatut(row);
    const feature = workflowDecisionFeature(status, WORKFLOW_FEATURE);
    return canActAsCurrentWorkflowValidator(
      status,
      this.auth.currentSession?.roles,
      this.auth.hasPermission(`${feature}:VALIDER`),
    );
  }

  openWorkflowDecision(row: ControleRow, action: WorkflowDecisionAction): void {
    if (!this.canRejectOrReturnWorkflow(row)) {
      return;
    }
    this.workflowDecisionOpen = true;
    this.workflowDecisionAction = action;
    this.workflowDecisionTarget = row;
    this.workflowDecisionText = '';
    this.workflowDecisionError = null;
  }

  closeWorkflowDecision(): void {
    this.workflowDecisionOpen = false;
    this.workflowDecisionAction = null;
    this.workflowDecisionTarget = null;
    this.workflowDecisionText = '';
    this.workflowDecisionError = null;
  }

  confirmWorkflowDecision(): void {
    if (!this.workflowDecisionTarget || !this.workflowDecisionAction) {
      return;
    }
    const text = this.workflowDecisionText.trim();
    if (this.workflowDecisionAction === 'rejeter' && !text) {
      this.workflowDecisionError = 'Le motif de rejet est obligatoire.';
      return;
    }
    const id = this.workflowDecisionTarget.id;
    if (id == null) {
      return;
    }
    const payload =
      this.workflowDecisionAction === 'rejeter' ? { motif: text } : { commentaire: text || null };
    const actionKind = this.workflowDecisionAction;
    const actionPath = actionKind === 'rejeter' ? 'rejeter' : 'retourner';
    const status = this.readWorkflowStatut(this.workflowDecisionTarget);
    const feature = workflowDecisionFeature(status, WORKFLOW_FEATURE);
    this.workflowSubmittingId = id;
    this.workflowDecisionError = null;
    this.http
      .put<unknown>(`${this.apiBaseUrl}/api/saisie-workflows/${actionPath}`, payload, {
        params: {
          resource: WORKFLOW_RESOURCE,
          recordId: String(id),
          feature,
        },
      })
      .subscribe({
        next: () => {
          this.workflowSubmittingId = null;
          this.closeWorkflowDecision();
          this.successMessage =
            actionKind === 'rejeter' ? 'Donnée rejetée.' : 'Donnée retournée pour correction.';
          this.reload();
        },
        error: (err: unknown) => {
          this.workflowSubmittingId = null;
          this.workflowDecisionError = formatHttpError(err, 'Action refusée.');
        },
      });
  }

  horairesLabel(row: ControleRow): string {
    const horaires = row.horairesFormation ?? [];
    if (!horaires.length) return '-';
    return horaires
      .map((h) => `${this.dayLabel(h.jourSemaine)} ${h.heureDebut ?? ''}-${h.heureFin ?? ''}`)
      .join(', ');
  }

  kitsLabel(row: ControleRow): string {
    const kits = row.kitsManuels ?? [];
    if (!kits.length) return '-';
    return kits.map((k) => `${this.refLabel(k.manuel)}: ${k.nombreKit ?? 0}`).join(', ');
  }

  trackByIndex(index: number): number {
    return index;
  }

  private emptyForm(): ControleForm {
    return {
      idAlpha: null,
      idPeriodeActivite: null,
      dateDemarrageAppren: '',
      idNiveauAlpha: null,
      conformiteProgramme: null,
      commentaire: '',
      horairesFormation: DAYS.map((d) => ({
        jourSemaine: d.value,
        label: d.label,
        selected: false,
        heureDebut: '',
        heureFin: '',
      })),
      kitsManuels: [{ idManuel: null, nombreKit: null, precisionAutre: '' }],
    };
  }

  private formFromRow(row: ControleRow): ControleForm {
    const form = this.emptyForm();
    form.idAlpha = row.alpha?.id ?? null;
    form.idPeriodeActivite = row.periodeActivite?.id ?? null;
    form.dateDemarrageAppren = row.dateDemarrageAppren ?? '';
    form.idNiveauAlpha = row.niveauAlpha?.id ?? null;
    form.conformiteProgramme = row.conformiteProgramme ?? null;
    form.commentaire = row.commentaire ?? '';
    const horaires = row.horairesFormation ?? [];
    for (const h of horaires) {
      const target = form.horairesFormation.find((x) => x.jourSemaine === h.jourSemaine);
      if (target) {
        target.selected = true;
        target.heureDebut = h.heureDebut ?? '';
        target.heureFin = h.heureFin ?? '';
      }
    }
    form.kitsManuels = (row.kitsManuels ?? []).map((k) => ({
      idManuel: k.manuel?.id ?? null,
      nombreKit: k.nombreKit ?? null,
      precisionAutre: k.precisionAutre ?? '',
    }));
    if (!form.kitsManuels.length) {
      form.kitsManuels = [{ idManuel: null, nombreKit: null, precisionAutre: '' }];
    }
    return form;
  }

  private toPayload(): {
    idAlpha: number | null;
    idPeriodeActivite: number | null;
    dateDemarrageAppren: string;
    idNiveauAlpha: number | null;
    conformiteProgramme: boolean | null;
    commentaire: string | null;
    horairesFormation: Array<{ jourSemaine: string; heureDebut: string; heureFin: string }>;
    kitsManuels: Array<{ idManuel: number; nombreKit: number; precisionAutre: string | null }>;
  } {
    return {
      idAlpha: this.form.idAlpha,
      idPeriodeActivite: this.form.idPeriodeActivite,
      dateDemarrageAppren: this.form.dateDemarrageAppren,
      idNiveauAlpha: this.form.idNiveauAlpha,
      conformiteProgramme: this.form.conformiteProgramme,
      commentaire: this.form.commentaire.trim() || null,
      horairesFormation: this.form.horairesFormation
        .filter((h) => h.selected)
        .map((h) => ({ jourSemaine: h.jourSemaine, heureDebut: h.heureDebut, heureFin: h.heureFin })),
      kitsManuels: this.form.kitsManuels
        .filter((k): k is KitForm & { idManuel: number } => k.idManuel != null)
        .map((k) => ({
          idManuel: k.idManuel,
          nombreKit: this.kitIsAutreManuel(k) ? 0 : Number(k.nombreKit ?? 0),
          precisionAutre: k.precisionAutre?.trim() || null,
        })),
    };
  }

  private dayLabel(day: string | null | undefined): string {
    return DAYS.find((d) => d.value === day)?.label ?? day ?? '-';
  }

  private nextValidationStep(row: ControleRow): string | null {
    if (!this.canValidate) return null;
    if (!row.valideeCoordonnateur && this.hasValidatorRole(['COORDONNATEUR'])) {
      if (this.readWorkflowStatut(row) !== 'SOUMIS') return null;
      return 'valider-coordonnateur';
    }
    if (row.valideeCoordonnateur && !row.valideeSuperviseur && this.hasValidatorRole(['SUPERVISEUR'])) {
      return 'valider-superviseur';
    }
    if (row.valideeSuperviseur && !row.valideeCentrale && this.hasValidatorRole(['SUPERVISEUR_AENF', 'DIRECTEUR'])) {
      return 'valider-centrale';
    }
    return null;
  }

  private loadWorkflowStatuses(): void {
    const ids = this.rows
      .map((r) => r.id)
      .filter((id): id is number => id != null && Number.isFinite(Number(id)))
      .map((id) => String(id));
    if (!ids.length) {
      this.tryOpenWorkflowDeepLink();
      return;
    }
    this.http
      .get<Record<string, Record<string, unknown>>>(`${this.apiBaseUrl}/api/saisie-workflows/statuses`, {
        params: {
          resource: WORKFLOW_RESOURCE,
          ids: ids.join(','),
        },
      })
      .subscribe({
        next: (statuses) => {
          this.rows = this.rows.map((row) => {
            const id = row.id;
            const st = id == null ? null : statuses[String(id)];
            return st ? { ...row, ...st } : row;
          });
          this.tryOpenWorkflowDeepLink();
        },
        error: () => {
          this.tryOpenWorkflowDeepLink();
        },
      });
  }

  private tryOpenWorkflowDeepLink(): void {
    if (!this.workflowDeepLinkPending) {
      return;
    }
    const recordId = readWorkflowDeepLinkRecordId(this.route);
    if (recordId == null) {
      return;
    }
    this.workflowDeepLinkPending = false;
    this.workflowQueueTab = readWorkflowDeepLinkTab(this.route);
    const row = this.rows.find((candidate) => candidate.id === recordId);
    if (row) {
      if (this.workflowQueueTab === 'ACTION' && this.canValidateRow(row)) {
        this.openEdit(row);
      } else if (this.canEdit && !this.isLocked(row)) {
        this.openEdit(row);
      }
    }
    clearWorkflowDeepLinkQueryParams(this.route, this.router);
  }

  private claimWorkflowThenReload(recordId: number): void {
    this.http
      .post<unknown>(
        `${this.apiBaseUrl}/api/saisie-workflows/claim`,
        {},
        {
          params: {
            resource: WORKFLOW_RESOURCE,
            recordId: String(recordId),
            feature: WORKFLOW_FEATURE,
          },
        },
      )
      .subscribe({
        next: () => this.reload(),
        error: () => this.reload(),
      });
  }

  private canMutateRow(row: ControleRow): boolean {
    return canShowWorkflowMutatingActions(row as Record<string, unknown>);
  }

  private readWorkflowStatut(row: ControleRow): string | null {
    const raw = row.workflowStatut;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    return raw.trim();
  }

  private isTransversalWorkflowLocked(row: ControleRow): boolean {
    const st = this.readWorkflowStatut(row);
    if (st == null) return false;
    return st !== 'BROUILLON' && st !== 'RETOURNE';
  }

  private hasValidatorRole(roles: string[]): boolean {
    return this.auth.hasAnyRole([...roles, 'ADMIN', 'SUPER_ADMIN', 'SUPER_ROOT']);
  }

  private httpError(err: HttpErrorResponse): string {
    const body = err.error as { message?: string } | string | null;
    if (typeof body === 'object' && body?.message) {
      return body.message;
    }
    if (typeof body === 'string' && body.trim()) {
      return body;
    }
    return err.message || 'Une erreur est survenue.';
  }
}
