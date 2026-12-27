import { ClientPager } from '@shared/mena-pagination/client-pager';
import { MenaPaginationComponent } from '@shared/mena-pagination/mena-pagination.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, Inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  menaActivitesRefOptions,
  menaActivitesRefOptionsWithAll,
  sortActivitesRefs,
} from '@features/activites-centre/activites-centre-select.util';
import { MenaRowActionButtonComponent } from '@shared/mena-row-action-button/mena-row-action-button.component';
import { MenaLoadingComponent } from '@shared/mena-loading/mena-loading.component';
import { AlphaCentreLookup } from '../alpha-centre-lookup';
import { MenaSearchableSelectComponent } from '@shared/mena-searchable-select/mena-searchable-select.component';
import { sortByLabel, toMenaSelectOptions } from '@shared/mena-searchable-select/mena-select-options.util';
import { forkJoin } from 'rxjs';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { formatHttpError } from '@core/utils/http-error.util';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import type { SpringPage } from '@models/centre';
import type { VisitePayload, VisiteRef, VisiteRow, VisiteSuiviMode } from '@models/visite';
import { AuthService } from '@services/auth.service';
import {
  clearWorkflowDeepLinkQueryParams,
  readWorkflowDeepLinkRecordId,
  readWorkflowDeepLinkTab,
} from '@core/workflow/workflow-deep-link.util';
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
} from '@core/workflow/workflow-row-actions.util';
import {
  workflowStatusBadgeClass,
  workflowStatusLabel,
} from '@core/workflow/workflow-status-display.util';
import { confirmEditOfOtherAuthor } from '@core/workflow/other-author-edit-confirm.util';

type AlphaOption = {
  idCentre?: number | null;
  id?: number | null;
  codeCentre?: string | null;
  codeAlpha?: string | null;
  libelleAlpha?: string | null;
  libelle?: string | null;
};

type VisitePayloadFieldKey = Exclude<keyof VisitePayload, 'mode' | 'idPeriodeActivite' | 'idNiveauAlpha'>;

type VisiteField = {
  key: VisitePayloadFieldKey;
  label: string;
  type: 'text' | 'number';
};

type MaitriseFieldKey =
  | 'maitriseSeanceLecture'
  | 'maitriseSeanceEcriture'
  | 'maitriseSeanceCalcul'
  | 'maitriseSeanceCvc';

type MaitriseField = {
  key: MaitriseFieldKey;
  label: string;
};

type MaitriseResponse = 'BONNE' | 'MOYENNE' | 'INSUFFISANT';
type VisiteFormMode = 'points' | 'suivi';
type CentralSource = 'Coordonnateur' | 'IEPP' | 'Superviseur';
type CentralRow = VisiteRow & { centralSource?: CentralSource };

const POINT_VISITE_FIELDS: MaitriseField[] = [
  { key: 'maitriseSeanceLecture', label: 'Maîtrise des séances de lecture' },
  { key: 'maitriseSeanceEcriture', label: 'Maîtrise des séances d’écriture' },
  { key: 'maitriseSeanceCalcul', label: 'Maîtrise des séances de calcul' },
  { key: 'maitriseSeanceCvc', label: 'Maîtrise des séances CVC' },
];

const MAITRISE_OPTIONS: Array<{ value: MaitriseResponse; label: string; hint: string }> = [
  { value: 'BONNE', label: 'Bonne', hint: 'Maîtrise satisfaisante' },
  { value: 'MOYENNE', label: 'Moyenne', hint: 'Maîtrise à consolider' },
  { value: 'INSUFFISANT', label: 'Insuffisant', hint: 'Accompagnement requis' },
];

const SUIVI_FIELDS_BY_MODE: Record<VisiteSuiviMode, VisiteField[]> = {
  conseiller: [
    { key: 'nombreVisiteRealiseParConseiller', label: 'Nombre des visites réalisées', type: 'number' },
    { key: 'nombreBulletinEffectueParConseiller', label: 'Nombre de bulletins effectués', type: 'number' },
  ],
  superviseur: [
    { key: 'nombreVisiteConseillerSuperviseurEffectue', label: 'Nombre de visites effectuées', type: 'number' },
    { key: 'nombreReunionBilanConseillerSuperviseur', label: 'Nombre de réunions bilan', type: 'number' },
  ],
  centrale: [
    { key: 'nombreVisiteRealiseParConseiller', label: 'Visites conseiller', type: 'number' },
    { key: 'nombreBulletinEffectueParConseiller', label: 'Bulletins conseiller', type: 'number' },
    { key: 'nombreVisiteEffectueParIepp', label: 'Visites IEPP', type: 'number' },
    { key: 'nombreReunionPointActiviteAlpha', label: 'Réunions IEPP', type: 'number' },
    { key: 'nombreVisiteConseillerSuperviseurEffectue', label: 'Visites superviseur', type: 'number' },
    { key: 'nombreReunionBilanConseillerSuperviseur', label: 'Réunions bilan superviseur', type: 'number' },
  ],
  iepp: [
    { key: 'nombreVisiteEffectueParIepp', label: 'Nombre de visites effectuées', type: 'number' },
    {
      key: 'nombreReunionPointActiviteAlpha',
      label: 'Nombre de réunions sur les activités relatives à l’alphabétisation',
      type: 'number',
    },
  ],
};

const MODE_SUBTITLES: Record<VisiteSuiviMode, string> = {
  conseiller: 'Suivi du conseiller : visites réalisées et bulletins effectués.',
  superviseur: 'Suivi par le superviseur : visites effectuées et réunions bilan.',
  iepp: 'Suivi par l’IEPP : visites effectuées et réunions sur les activités d’alphabétisation.',
  centrale: 'Suivi central AENF : visites validées par le coordonnateur, suivis IEPP validés et suivis superviseur validés.',
};

const POINTS_VISITES_CREATE_PERMISSION = 'POINTS_VISITES:CREER';
const POINTS_VISITES_UPDATE_PERMISSION = 'POINTS_VISITES:MODIFIER';
const VALIDATION_COORDONNATEUR_PERMISSION = 'VALIDATION_VISITES_CONSEILLER:VALIDER';
const SUIVI_PERMISSION_BY_MODE: Record<VisiteSuiviMode, string> = {
  conseiller: 'SUIVI_CONSEILLER:MODIFIER',
  superviseur: 'SUIVI_SUPERVISEUR:MODIFIER',
  iepp: 'SUIVI_IEPP:MODIFIER',
  centrale: 'SUIVI_CENTRALE:LIRE',
};
const SUIVI_CREATE_PERMISSION_BY_MODE: Partial<Record<VisiteSuiviMode, string>> = {
  superviseur: 'SUIVI_SUPERVISEUR:CREER',
  iepp: 'SUIVI_IEPP:CREER',
};
const SUIVI_VALIDATE_PERMISSION_BY_MODE: Partial<Record<VisiteSuiviMode, string>> = {
  superviseur: 'SUIVI_SUPERVISEUR:VALIDER',
  iepp: 'SUIVI_IEPP:VALIDER',
};
const API_PATH_BY_MODE: Record<VisiteSuiviMode, string> = {
  conseiller: '/api/visite',
  superviseur: '/api/suivi-superviseur',
  iepp: '/api/suivi-iepp',
  centrale: '/api/suivi-superviseur',
};

/** Workflow transversal (saisie_workflow) pour les points de visite conseiller. */
const VISITE_WORKFLOW_RESOURCE = '/api/visite';
const VISITE_WORKFLOW_FEATURE_SUBMIT = 'POINTS_VISITES';
const VISITE_WORKFLOW_FEATURE_COORD = 'VALIDATION_VISITES_CONSEILLER';
/** Paliers après le coordonnateur (superviseur puis central) : feature du workflow transversal. */
const VISITE_WORKFLOW_FEATURE_UPPER = 'SAISIE_DONNEES';

type WorkflowDecisionAction = 'rejeter' | 'retourner';

@Component({
  selector: 'app-activites-centre-visite',
  standalone: true,
  imports: [
    MenaLoadingComponent,
    MenaPaginationComponent,
    CommonModule,
    FormsModule,
    RouterLink,
    MenaRowActionButtonComponent,
    MenaSearchableSelectComponent,
    MenaWorkflowQueueToolbarComponent,
  ],
  templateUrl: './activites-centre-visite.component.html',
  styleUrl: './activites-centre-visite.component.css',
})
export class ActivitesCentreVisiteComponent implements OnInit {
  pageTitle = 'ACTIVITES CENTRE — Visite';
  mode: VisiteSuiviMode = 'conseiller';
  loading = false;
  saving = false;
  errorMessage: string | null = null;
  successMessage: string | null = null;

  rows: CentralRow[] = [];
  /** Centres Alpha connus (fiches chargées, recherches) : plus de téléchargement complet (plafonné à 1000). */
  readonly alphaLookup: AlphaCentreLookup;

  get alphas(): AlphaOption[] {
    return this.alphaLookup.known as AlphaOption[];
  }
  periodes: VisiteRef[] = [];
  niveaux: VisiteRef[] = [];
  searchText = '';
  filterAlphaId: number | '' = '';
  filterPeriodeId: number | '' = '';
  workflowQueueTab: WorkflowQueueTab = 'ACTION';
  workflowFilterConseiller = '';

  createOpen = false;
  editTarget: VisiteRow | null = null;
  deleteTarget: VisiteRow | null = null;
  validationTarget: VisiteRow | null = null;
  workflowSubmittingId: number | null = null;
  workflowDecisionOpen = false;
  workflowDecisionAction: WorkflowDecisionAction | null = null;
  workflowDecisionTarget: CentralRow | null = null;
  workflowDecisionText = '';
  workflowDecisionError: string | null = null;

  form: VisitePayload = this.emptyForm();
  formMode: VisiteFormMode = 'suivi';

  private workflowDeepLinkPending = true;

  constructor(
    private readonly http: HttpClient,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
    readonly auth: AuthService,
  ) {
    this.alphaLookup = new AlphaCentreLookup(http, apiBaseUrl);
  }

  get showWorkflowQueueTabs(): boolean {
    return this.mode === 'conseiller';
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
    const title = this.route.snapshot.data['title'];
    const mode = this.route.snapshot.data['mode'];
    if (typeof title === 'string' && title.trim()) {
      this.pageTitle = title.trim();
    }
    if (mode === 'conseiller' || mode === 'superviseur' || mode === 'iepp' || mode === 'centrale') {
      this.mode = mode;
    }
    this.reload();
  }

  get subtitle(): string {
    return MODE_SUBTITLES[this.mode];
  }

  get suiviFields(): VisiteField[] {
    return SUIVI_FIELDS_BY_MODE[this.mode];
  }

  get pointVisiteFields(): MaitriseField[] {
    return POINT_VISITE_FIELDS;
  }

  get showMaitriseColumns(): boolean {
    return this.mode === 'conseiller';
  }

  /** Niveau Alpha visible pour les suivis superviseur / IEPP (et agrégat centrale). */
  get showNiveauAlphaColumn(): boolean {
    return this.mode === 'superviseur' || this.mode === 'iepp' || this.mode === 'centrale';
  }

  /** Select niveau obligatoire en formulaire points ou suivi superviseur/IEPP. */
  get showNiveauAlphaField(): boolean {
    return (
      this.formMode === 'points' ||
      (this.formMode === 'suivi' && (this.mode === 'superviseur' || this.mode === 'iepp'))
    );
  }

  get tableColspan(): number {
    return (
      5 +
      this.suiviFields.length +
      (this.showMaitriseColumns ? this.pointVisiteFields.length : 0) +
      (this.showNiveauAlphaColumn ? 1 : 0) +
      auteurColumnCount(this.auth.currentSession?.roles)
    );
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

  conseillerLabel(row: CentralRow): string {
    return conseillerDisplayName(row);
  }

  coordonnateurLabel(row: CentralRow): string {
    return validateurCoordDisplayName(row);
  }

  superviseurLabel(row: CentralRow): string {
    return validateurSupDisplayName(row);
  }

  centralLabel(row: CentralRow): string {
    return validateurCentralDisplayName(row);
  }

  get maitriseOptions(): Array<{ value: MaitriseResponse; label: string; hint: string }> {
    return MAITRISE_OPTIONS;
  }

  get formTitle(): string {
    const action = this.editTarget ? 'Modifier' : 'Créer';
    return this.formMode === 'points' ? `${action} les points des visites` : `${action} le suivi de visite`;
  }

  get formDescription(): string {
    return this.formMode === 'points'
      ? 'Évaluez la maîtrise observée pendant les séances.'
      : this.subtitle;
  }

  get canCreatePoints(): boolean {
    return this.auth.hasPermission(POINTS_VISITES_CREATE_PERMISSION);
  }

  get canUpdatePoints(): boolean {
    return this.auth.hasPermission(POINTS_VISITES_UPDATE_PERMISSION);
  }

  get canManageSuivi(): boolean {
    return this.auth.hasPermission(SUIVI_PERMISSION_BY_MODE[this.mode]);
  }

  get canCreateSuivi(): boolean {
    const permission = SUIVI_CREATE_PERMISSION_BY_MODE[this.mode];
    return permission ? this.auth.hasPermission(permission) : false;
  }

  get canValidateCoordonnateur(): boolean {
    return this.mode === 'conseiller' && this.auth.hasPermission(VALIDATION_COORDONNATEUR_PERMISSION);
  }

  get canValidateSuivi(): boolean {
    const permission = SUIVI_VALIDATE_PERMISSION_BY_MODE[this.mode];
    return permission ? this.auth.hasPermission(permission) : false;
  }

  /** Pagination de la liste (côté navigateur, après filtrage). */
  readonly listPager = new ClientPager(20);

  get filteredRows(): CentralRow[] {
    const q = this.searchText.trim().toLowerCase();
    return this.rows.filter((row) => {
      const alphaId = this.alphaId(row);
      if (this.filterAlphaId !== '' && alphaId !== Number(this.filterAlphaId)) {
        return false;
      }
      const periodeId = row.periodeActivite?.id ?? null;
      if (this.filterPeriodeId !== '' && periodeId !== Number(this.filterPeriodeId)) {
        return false;
      }
      if (this.showWorkflowQueueTabs) {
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
      }
      if (!q) {
        return true;
      }
      return [
        row.id,
        row.centralSource,
        row.alpha?.code,
        row.alpha?.libelle,
        row.conseillerNom,
        this.coordonnateurLabel(row),
        this.superviseurLabel(row),
        this.centralLabel(row),
        row.periodeActivite?.code,
        row.periodeActivite?.libelle,
        row.maitriseSeanceLecture,
        row.maitriseSeanceEcriture,
        row.maitriseSeanceCalcul,
        row.maitriseSeanceCvc,
      ]
        .filter((v) => v !== null && v !== undefined)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }

  reload(): void {
    if (this.mode === 'centrale') {
      this.reloadCentrale();
      return;
    }
    this.loading = true;
    this.errorMessage = null;
    forkJoin({
      visites: this.http.get<VisiteRow[]>(`${this.apiBaseUrl}${this.apiPath()}`),
      periodes: this.http.get<VisiteRef[]>(`${this.apiBaseUrl}/api/PeriodeActivites`),
      niveaux: this.http.get<unknown>(`${this.apiBaseUrl}/api/niveaualpha`),
    }).subscribe({
      next: ({ visites, periodes, niveaux }) => {
        this.rows = (unwrapListBody(visites) as VisiteRow[]).sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
        this.alphaLookup.rememberFromRows(this.rows.map((r) => r.alpha));
        this.periodes = sortActivitesRefs(unwrapListBody(periodes) as VisiteRef[]);
        this.niveaux = sortActivitesRefs(unwrapListBody(niveaux) as VisiteRef[]);
        this.loading = false;
        this.loadVisiteWorkflowStatuses();
      },
      error: (err) => this.onError(err),
    });
  }

  private reloadCentrale(): void {
    this.loading = true;
    this.errorMessage = null;
    forkJoin({
      visites: this.http.get<VisiteRow[]>(`${this.apiBaseUrl}/api/visite`),
      suivisIepp: this.http.get<VisiteRow[]>(`${this.apiBaseUrl}/api/suivi-iepp`),
      suivisSuperviseur: this.http.get<VisiteRow[]>(`${this.apiBaseUrl}/api/suivi-superviseur`),
      periodes: this.http.get<VisiteRef[]>(`${this.apiBaseUrl}/api/PeriodeActivites`),
      niveaux: this.http.get<unknown>(`${this.apiBaseUrl}/api/niveaualpha`),
    }).subscribe({
      next: ({ visites, suivisIepp, suivisSuperviseur, periodes, niveaux }) => {
        const visitesValidees: CentralRow[] = (unwrapListBody(visites) as VisiteRow[])
          .filter((row) => Boolean(row.valideeCoordonnateur))
          .map((row) => ({ ...row, centralSource: 'Coordonnateur' }));
        const ieppValidees: CentralRow[] = (unwrapListBody(suivisIepp) as VisiteRow[])
          .filter((row) => Boolean(row.valideeIepp))
          .map((row) => ({ ...row, centralSource: 'IEPP' }));
        const superviseurValidees: CentralRow[] = (unwrapListBody(suivisSuperviseur) as VisiteRow[])
          .filter((row) => Boolean(row.valideeSuperviseur))
          .map((row) => ({ ...row, centralSource: 'Superviseur' }));
        this.rows = [...visitesValidees, ...ieppValidees, ...superviseurValidees]
          .sort((a, b) => this.centralSortKey(a).localeCompare(this.centralSortKey(b)));
        this.alphaLookup.rememberFromRows(this.rows.map((r) => r.alpha));
        this.periodes = sortActivitesRefs(unwrapListBody(periodes) as VisiteRef[]);
        this.niveaux = sortActivitesRefs(unwrapListBody(niveaux) as VisiteRef[]);
        this.loading = false;
      },
      error: (err) => this.onError(err),
    });
  }

  openCreate(mode: VisiteFormMode = 'suivi'): void {
    this.successMessage = null;
    this.errorMessage = null;
    if (mode === 'points' && this.mode !== 'conseiller') {
      this.errorMessage = 'Les points des visites sont enregistrés uniquement dans le flux conseiller.';
      return;
    }
    if (mode === 'suivi') {
      if (this.mode === 'conseiller') {
        this.errorMessage = 'Le suivi conseiller est calculé automatiquement à partir des lignes de visite.';
        return;
      }
      if (this.mode === 'centrale') {
        this.errorMessage = 'Le suivi central est consultatif.';
        return;
      }
      if (!this.canCreateSuivi) {
        this.errorMessage = 'Vous n’avez pas la permission de créer ce suivi.';
        return;
      }
      this.editTarget = null;
      this.formMode = mode;
      this.form = this.emptyForm();
      if (this.filterAlphaId !== '') {
        this.form.idAlpha = Number(this.filterAlphaId);
      }
      if (this.filterPeriodeId !== '') {
        this.form.idPeriodeActivite = Number(this.filterPeriodeId);
      }
      this.createOpen = true;
      return;
    }
    if (!this.canCreatePoints) {
      this.errorMessage = 'Vous n’avez pas la permission de créer les points des visites.';
      return;
    }
    this.editTarget = null;
    this.formMode = mode;
    this.form = this.emptyForm();
    if (this.filterAlphaId !== '') {
      this.form.idAlpha = Number(this.filterAlphaId);
    }
    if (this.filterPeriodeId !== '') {
      this.form.idPeriodeActivite = Number(this.filterPeriodeId);
    }
    this.createOpen = true;
  }

  openEdit(row: VisiteRow, mode: VisiteFormMode = 'suivi'): void {
    this.successMessage = null;
    this.errorMessage = null;
    if (mode === 'points' && this.mode !== 'conseiller') {
      this.errorMessage = 'Les points des visites sont enregistrés uniquement dans le flux conseiller.';
      return;
    }
    if (mode === 'points' && this.isConseillerLocked(row)) {
      this.errorMessage = 'Modification impossible : le superviseur a déjà effectué son suivi.';
      return;
    }
    if (mode === 'suivi' && this.isSuiviLocked(row)) {
      this.errorMessage = this.lockReason(row);
      return;
    }
    if (mode === 'suivi' && this.mode === 'centrale') {
      this.errorMessage = 'Le suivi central est consultatif.';
      return;
    }
    if (mode === 'points' && !this.canUpdatePoints) {
      this.errorMessage = 'Vous n’avez pas la permission de modifier les points des visites.';
      return;
    }
    if (mode === 'suivi' && !this.canManageSuivi) {
      this.errorMessage = 'Vous n’avez pas la permission de modifier ce suivi.';
      return;
    }
    if (!confirmEditOfOtherAuthor(this.auth, row as unknown as Record<string, unknown>)) return;
    this.createOpen = false;
    this.editTarget = row;
    this.formMode = mode;
    this.form = this.toPayload(row);
  }

  closeForm(): void {
    if (this.saving) {
      return;
    }
    this.createOpen = false;
    this.editTarget = null;
    this.formMode = 'suivi';
    this.form = this.emptyForm();
  }

  save(): void {
    if (this.saving) {
      return;
    }
    const payload = this.normalizePayload(this.form);
    if (!payload.idAlpha) {
      this.errorMessage = 'Le centre Alpha est obligatoire.';
      return;
    }
    this.errorMessage = null;
    this.successMessage = null;

    const editId = this.editTarget?.id;
    if (editId == null && payload.idPeriodeActivite == null) {
      this.errorMessage = 'La période d’activité est obligatoire.';
      return;
    }
    if (this.formMode === 'points' && !payload.idNiveauAlpha) {
      this.errorMessage = 'Le niveau Alpha est obligatoire.';
      return;
    }
    if (
      this.formMode === 'suivi' &&
      (this.mode === 'superviseur' || this.mode === 'iepp') &&
      !payload.idNiveauAlpha
    ) {
      this.errorMessage = 'Le niveau Alpha est obligatoire.';
      return;
    }
    if (this.formMode === 'points' && this.mode !== 'conseiller') {
      this.errorMessage = 'Les points des visites sont enregistrés uniquement dans le flux conseiller.';
      return;
    }
    if (this.formMode === 'suivi' && this.mode === 'conseiller' && editId == null) {
      this.errorMessage = 'Le suivi doit être mis à jour sur une ligne existante.';
      return;
    }
    if (this.formMode === 'points' && editId == null && !this.canCreatePoints) {
      this.errorMessage = 'Vous n’avez pas la permission de créer les points des visites.';
      return;
    }
    if (this.formMode === 'points' && editId != null && !this.canUpdatePoints) {
      this.errorMessage = 'Vous n’avez pas la permission d’enregistrer les points des visites.';
      return;
    }
    if (this.formMode === 'suivi' && editId == null && !this.canCreateSuivi) {
      this.errorMessage = 'Vous n’avez pas la permission de créer ce suivi.';
      return;
    }
    if (this.formMode === 'suivi' && editId != null && !this.canManageSuivi) {
      this.errorMessage = 'Vous n’avez pas la permission d’enregistrer ce suivi.';
      return;
    }
    payload.mode = this.formMode === 'points' ? 'points' : this.mode;
    const apiPayload = this.toApiPayload(payload);
    this.saving = true;
    const request$ = editId == null
      ? this.http.post<VisiteRow>(`${this.apiBaseUrl}${this.apiPath()}`, apiPayload)
      : this.http.put<VisiteRow>(`${this.apiBaseUrl}${this.apiPath()}/${encodeURIComponent(String(editId))}`, apiPayload);

    request$.subscribe({
      next: (created) => {
        this.saving = false;
        this.createOpen = false;
        this.editTarget = null;
        this.form = this.emptyForm();
        const label = this.formMode === 'points' ? 'Points des visites' : 'Suivi de visite';
        this.successMessage = editId == null ? `${label} créé.` : `${label} mis à jour.`;
        const newId =
          this.formMode === 'points' && this.mode === 'conseiller' && editId == null && created?.id != null
            ? Number(created.id)
            : null;
        if (newId != null && !Number.isNaN(newId)) {
          this.claimVisiteWorkflowThenReload(newId);
          return;
        }
        this.reload();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = this.formatError(err);
      },
    });
  }

  askDelete(row: VisiteRow): void {
    this.errorMessage = null;
    this.successMessage = null;
    this.deleteTarget = row;
  }

  closeDelete(): void {
    if (!this.saving) {
      this.deleteTarget = null;
    }
  }

  deleteConfirmed(): void {
    const id = this.deleteTarget?.id;
    if (id == null || this.saving) {
      return;
    }
    this.saving = true;
    this.errorMessage = null;
    this.http.delete<void>(`${this.apiBaseUrl}${this.apiPath()}/${encodeURIComponent(String(id))}`).subscribe({
      next: () => {
        this.saving = false;
        this.deleteTarget = null;
        this.successMessage = 'Suivi de visite supprimé.';
        this.reload();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = this.formatError(err);
      },
    });
  }

  askValidation(row: VisiteRow): void {
    if (!this.canValidateRow(row) || this.saving) {
      return;
    }
    this.errorMessage = null;
    this.successMessage = null;
    this.validationTarget = row;
  }

  closeValidation(): void {
    if (!this.saving) {
      this.validationTarget = null;
    }
  }

  validationConfirmed(): void {
    const target = this.validationTarget;
    if (!target || this.saving) {
      return;
    }
    this.validateRow(target);
  }

  clearFilters(): void {
    this.searchText = '';
    this.filterAlphaId = '';
    this.filterPeriodeId = '';
    this.workflowFilterConseiller = '';
  }

  onWorkflowQueueTabChange(tab: WorkflowQueueTab): void {
    this.workflowQueueTab = tab;
  }

  onWorkflowCentreFilterChange(centreId: number | ''): void {
    this.filterAlphaId = centreId;
  }

  alphaId(row: VisiteRow): number | null {
    return row.alpha?.id ?? row.idAlpha ?? null;
  }

  centralSource(row: CentralRow): string {
    return row.centralSource ?? '—';
  }

  validationIndicator(row: CentralRow): string {
    if (this.mode === 'centrale') {
      if (row.centralSource === 'Coordonnateur') return 'Validé coordonnateur';
      if (row.centralSource === 'IEPP') return 'Validé IEPP';
      if (row.centralSource === 'Superviseur') return 'Validé superviseur';
      return 'Validé';
    }
    if (this.mode === 'conseiller') {
      return workflowStatusLabel(row, {
        username: this.auth.currentSession?.username,
        validatorView: actsAsWorkflowValidator(this.auth.currentSession),
      });
    }
    if (this.mode === 'iepp') {
      return row.valideeIepp ? 'Validé IEPP' : 'En attente IEPP';
    }
    if (this.mode === 'superviseur') {
      return row.valideeSuperviseur ? 'Validé superviseur' : 'En attente superviseur';
    }
    return '—';
  }

  workflowDecisionTooltip(row: CentralRow): string {
    return decisionTooltip(row, this.validationIndicator(row));
  }

  validationIndicatorClass(row: CentralRow): string {
    if (this.mode === 'centrale' || this.isRowValidated(row)) {
      if (row.centralSource === 'Coordonnateur' || this.mode === 'conseiller')
        return 'validation-badge validation-coordonnateur';
      if (row.centralSource === 'IEPP' || this.mode === 'iepp') return 'validation-badge validation-iepp';
      if (row.centralSource === 'Superviseur' || this.mode === 'superviseur')
        return 'validation-badge validation-superviseur';
      return 'validation-badge validation-ok';
    }
    if (this.mode === 'conseiller') {
      const badge = workflowStatusBadgeClass(row, {
        username: this.auth.currentSession?.username,
        validatorView: actsAsWorkflowValidator(this.auth.currentSession),
      });
      if (badge === 'badge-danger') return 'validation-badge validation-rejet';
      if (badge === 'badge-warning') return 'validation-badge validation-brouillon';
      if (badge === 'badge-secondary') return 'validation-badge validation-pending';
      if (badge === 'badge-info') return 'validation-badge validation-coordonnateur';
      if (badge === 'badge-primary') return 'validation-badge validation-superviseur';
      if (badge === 'badge-success') return 'validation-badge validation-ok';
    }
    return 'validation-badge validation-pending';
  }

  alphaLabel(row: VisiteRow): string {
    const ref = row.alpha;
    if (!ref) {
      return '—';
    }
    return [ref.code, ref.libelle].filter(Boolean).join(' — ') || `Alpha #${ref.id ?? '—'}`;
  }

  periodeLabel(row: VisiteRow): string {
    const ref = row.periodeActivite;
    if (!ref) {
      return '—';
    }
    return [ref.code, ref.libelle].filter(Boolean).join(' — ') || `Période #${ref.id ?? '—'}`;
  }

  niveauAlphaLabel(row: VisiteRow): string {
    const ref = row.niveauAlpha;
    if (!ref) {
      return '—';
    }
    return [ref.code, ref.libelle].filter(Boolean).join(' — ') || `Niveau #${ref.id ?? '—'}`;
  }

  periodeOptionLabel(p: VisiteRef): string {
    return p.libelle?.trim() || `Période #${p.id ?? '—'}`;
  }

  alphaOptionValue(alpha: AlphaOption): number | null {
    return alpha.idCentre ?? alpha.id ?? null;
  }

  alphaOptionLabel(alpha: AlphaOption): string {
    const libelle = alpha.libelleAlpha?.trim() || alpha.libelle?.trim();
    return libelle || `Alpha #${this.alphaOptionValue(alpha) ?? '—'}`;
  }

  menaAlphaFilterOptions() {
    return menaActivitesRefOptionsWithAll(
      this.alphas,
      (a) => this.alphaOptionValue(a as AlphaOption) ?? '',
      'Tous',
      '',
    );
  }

  menaPeriodeFilterOptions() {
    return menaActivitesRefOptionsWithAll(
      this.periodes,
      (p) => p.id ?? '',
      'Toutes',
      '',
    );
  }

  menaAlphaFormOptions() {
    return toMenaSelectOptions(this.alphas, (a) => this.alphaOptionValue(a), (a) => this.alphaOptionLabel(a));
  }

  menaPeriodeFormOptions() {
    return menaActivitesRefOptions(this.periodes, (p) => p.id ?? null);
  }

  menaNiveauFormOptions() {
    return menaActivitesRefOptions(this.niveaux, (n) => n.id ?? null);
  }

  onAlphaFormChange(): void {
    this.form.idNiveauAlpha = null;
  }

  fieldValue(row: VisiteRow, key: VisitePayloadFieldKey): string | number {
    return row[key] ?? '—';
  }

  canEditPoints(row: VisiteRow): boolean {
    return this.canUpdatePoints && !this.isConseillerLocked(row);
  }

  canEditSuivi(row: VisiteRow): boolean {
    return this.mode !== 'centrale' && this.canManageSuivi && !this.isSuiviLocked(row);
  }

  isConseillerLocked(row: VisiteRow): boolean {
    const r = row as CentralRow;
    if (!this.canMutateVisiteRow(r)) {
      return true;
    }
    if (!this.isPointsWorkflowEditable(r)) {
      return true;
    }
    const st = this.readWorkflowStatut(r);
    if (st === 'RETOURNE' || st === 'BROUILLON') {
      return false;
    }
    return Boolean(row.valideeCoordonnateur);
  }

  isSuiviLocked(row: VisiteRow): boolean {
    if (this.mode === 'conseiller') return Boolean(row.valideeCoordonnateur);
    if (this.mode === 'iepp') return Boolean(row.valideeIepp);
    if (this.mode === 'superviseur') return Boolean(row.valideeSuperviseur);
    return false;
  }

  lockReason(row: VisiteRow): string {
    if (this.mode === 'conseiller') {
      if (row.valideeCoordonnateur) {
        return 'Modification impossible : le coordonnateur a déjà validé cette visite.';
      }
      if (!this.isPointsWorkflowEditable(row as CentralRow)) {
        return 'Modification impossible : la donnée est soumise ou en cours de validation.';
      }
    }
    if (this.mode === 'iepp' && row.valideeIepp) {
      return 'Modification impossible : le suivi IEPP est déjà validé.';
    }
    if (this.mode === 'superviseur' && row.valideeSuperviseur) {
      return 'Modification impossible : le suivi superviseur est déjà validé.';
    }
    return '';
  }

  validateRow(row: VisiteRow): void {
    if (row.id == null || this.saving) return;
    const id = row.id;
    this.saving = true;
    this.errorMessage = null;
    this.successMessage = null;

    const finalizeOk = (): void => {
      this.saving = false;
      this.validationTarget = null;
      this.successMessage = 'Validation effectuée.';
      this.reload();
    };
    const finalizeErr = (err: unknown): void => {
      this.saving = false;
      this.validationTarget = null;
      this.errorMessage = this.formatError(err);
    };

    if (this.mode === 'conseiller' && this.canValidateUpperWorkflowLevel(row)) {
      this.http
        .put<unknown>(`${this.apiBaseUrl}/api/saisie-workflows/valider`, {}, {
          params: { resource: VISITE_WORKFLOW_RESOURCE, recordId: String(id), feature: VISITE_WORKFLOW_FEATURE_UPPER },
        })
        .subscribe({
          next: () => finalizeOk(),
          error: (err) => finalizeErr(err),
        });
      return;
    }

    if (this.mode === 'conseiller') {
      const st = this.readWorkflowStatut(row as CentralRow);
      const pathCoord = `${this.apiBaseUrl}${this.apiPath()}/${id}/valider-coordonnateur`;
      if (st !== 'SOUMIS') {
        this.saving = false;
        this.validationTarget = null;
        this.errorMessage =
          'Le conseiller doit d’abord soumettre la ligne pour validation (bouton Soumettre).';
        return;
      }
      if (!this.canValidateCoordonnateur) {
        this.saving = false;
        this.validationTarget = null;
        this.errorMessage = 'Vous n’avez pas la permission de valider cette ligne.';
        return;
      }
      this.http.put<VisiteRow>(pathCoord, {}).subscribe({
        next: () => finalizeOk(),
        error: (err) => finalizeErr(err),
      });
      return;
    }

    const path = `${this.apiBaseUrl}${this.apiPath()}/${id}/valider`;
    this.http.put<VisiteRow>(path, {}).subscribe({
      next: () => finalizeOk(),
      error: (err) => finalizeErr(err),
    });
  }

  private canMutateVisiteRow(row: CentralRow): boolean {
    return canShowWorkflowMutatingActions(row as Record<string, unknown>);
  }

  /**
   * Validation superviseur / centrale d'une visite déjà validée par le coordonnateur
   * (statut VALIDEE_COORDONNATEUR ou VALIDEE_SUPERVISEUR), via le workflow transversal.
   */
  canValidateUpperWorkflowLevel(row: VisiteRow): boolean {
    if (this.mode !== 'conseiller' || !this.canMutateVisiteRow(row as CentralRow)) {
      return false;
    }
    const status = this.readWorkflowStatut(row as CentralRow);
    if (status !== 'VALIDEE_COORDONNATEUR' && status !== 'VALIDEE_SUPERVISEUR') {
      return false;
    }
    return canActAsCurrentWorkflowValidator(
      status,
      this.auth.currentSession?.roles,
      this.auth.hasPermission(`${VISITE_WORKFLOW_FEATURE_UPPER}:VALIDER`),
    );
  }

  canValidateRow(row: VisiteRow): boolean {
    if (!this.canMutateVisiteRow(row as CentralRow)) {
      return false;
    }
    if (this.canValidateUpperWorkflowLevel(row)) {
      return true;
    }
    if (!(this.canValidateCoordonnateur || this.canValidateSuivi) || this.isRowValidated(row)) {
      return false;
    }
    if (this.mode === 'conseiller' && this.canValidateCoordonnateur) {
      return this.readWorkflowStatut(row as CentralRow) === 'SOUMIS';
    }
    return true;
  }

  isRowValidated(row: VisiteRow): boolean {
    if (this.mode === 'conseiller') return Boolean(row.valideeCoordonnateur);
    if (this.mode === 'iepp') return Boolean(row.valideeIepp);
    if (this.mode === 'superviseur') return Boolean(row.valideeSuperviseur);
    return false;
  }

  maitriseValue(row: VisiteRow, key: MaitriseFieldKey): string {
    const value = row[key];
    return this.maitriseDisplayValue(value);
  }

  optionClass(value: MaitriseResponse): string {
    return `rating-${value.toLowerCase()}`;
  }

  isDeleteLocked(row: VisiteRow): boolean {
    if (this.mode === 'conseiller') {
      return this.isConseillerLocked(row);
    }
    return this.isSuiviLocked(row);
  }

  deleteTargetLabel(): string {
    if (!this.deleteTarget) {
      return '';
    }
    return `${this.alphaLabel(this.deleteTarget)} (#${this.deleteTarget.id ?? '—'})`;
  }

  canSubmitVisiteWorkflow(row: CentralRow): boolean {
    if (this.mode !== 'conseiller' || this.saving || row.id == null || !this.canMutateVisiteRow(row)) {
      return false;
    }
    if (!this.auth.hasPermission(`${VISITE_WORKFLOW_FEATURE_SUBMIT}:MODIFIER`)) {
      return false;
    }
    if (this.workflowSubmittingId != null && this.workflowSubmittingId === row.id) {
      return false;
    }
    const st = this.readWorkflowStatut(row);
    return st === 'BROUILLON' || st === 'RETOURNE';
  }

  submitVisiteWorkflow(row: CentralRow): void {
    const id = row.id;
    if (id == null || this.workflowSubmittingId != null) {
      return;
    }
    this.workflowSubmittingId = id;
    this.errorMessage = null;
    this.http
      .put<unknown>(`${this.apiBaseUrl}/api/saisie-workflows/soumettre`, {}, {
        params: {
          resource: VISITE_WORKFLOW_RESOURCE,
          recordId: String(id),
          feature: VISITE_WORKFLOW_FEATURE_SUBMIT,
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

  canRejectOrReturnVisiteWorkflow(row: CentralRow): boolean {
    if (this.mode !== 'conseiller' || this.workflowSubmittingId != null || !this.canMutateVisiteRow(row)) {
      return false;
    }
    const status = this.readWorkflowStatut(row);
    const feature = workflowDecisionFeature(status, 'SAISIE_DONNEES', VISITE_WORKFLOW_FEATURE_COORD);
    return canActAsCurrentWorkflowValidator(
      status,
      this.auth.currentSession?.roles,
      this.auth.hasPermission(`${feature}:VALIDER`),
    );
  }

  openWorkflowDecisionVisite(row: CentralRow, action: WorkflowDecisionAction): void {
    if (!this.canRejectOrReturnVisiteWorkflow(row)) {
      return;
    }
    this.workflowDecisionOpen = true;
    this.workflowDecisionAction = action;
    this.workflowDecisionTarget = row;
    this.workflowDecisionText = '';
    this.workflowDecisionError = null;
  }

  closeWorkflowDecisionVisite(): void {
    this.workflowDecisionOpen = false;
    this.workflowDecisionAction = null;
    this.workflowDecisionTarget = null;
    this.workflowDecisionText = '';
    this.workflowDecisionError = null;
  }

  confirmWorkflowDecisionVisite(): void {
    if (!this.workflowDecisionTarget || !this.workflowDecisionAction) {
      return;
    }
    const text = this.workflowDecisionText.trim();
    if (this.workflowDecisionAction === 'rejeter' && !text) {
      this.workflowDecisionError = 'Le motif de rejet est obligatoire.';
      return;
    }
    const payload =
      this.workflowDecisionAction === 'rejeter' ? { motif: text } : { commentaire: text || null };
    const id = this.workflowDecisionTarget.id;
    if (id == null) {
      return;
    }
    const actionKind = this.workflowDecisionAction;
    this.workflowSubmittingId = id;
    this.workflowDecisionError = null;
    const actionPath = this.workflowDecisionAction === 'rejeter' ? 'rejeter' : 'retourner';
    const status = this.readWorkflowStatut(this.workflowDecisionTarget);
    const feature = workflowDecisionFeature(
      status,
      'SAISIE_DONNEES',
      VISITE_WORKFLOW_FEATURE_COORD,
    );
    this.http
      .put<unknown>(`${this.apiBaseUrl}/api/saisie-workflows/${actionPath}`, payload, {
        params: {
          resource: VISITE_WORKFLOW_RESOURCE,
          recordId: String(id),
          feature,
        },
      })
      .subscribe({
        next: () => {
          this.workflowSubmittingId = null;
          this.closeWorkflowDecisionVisite();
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

  private loadVisiteWorkflowStatuses(): void {
    if (this.mode !== 'conseiller' || !this.rows.length) {
      return;
    }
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
          resource: VISITE_WORKFLOW_RESOURCE,
          ids: ids.join(','),
        },
      })
      .subscribe({
        next: (statuses) => {
          this.rows = this.rows.map((row) => {
            const id = row.id;
            const st = id == null ? null : statuses[String(id)];
            return st ? { ...row, ...st, id: row.id } : row;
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
    // Lien depuis une alerte : n'ouvrir le formulaire que si l'utilisateur peut réellement modifier la fiche.
    // Un validateur (coordonnateur, superviseur…) arrive simplement sur la liste, dans le bon onglet.
    if (row) {
      if (this.mode === 'conseiller') {
        if (this.canEditPoints(row)) {
          this.openEdit(row, 'points');
        }
      } else if (this.canEditSuivi(row)) {
        this.openEdit(row, 'suivi');
      }
    }
    clearWorkflowDeepLinkQueryParams(this.route, this.router);
  }

  private claimVisiteWorkflowThenReload(recordId: number): void {
    this.http
      .post<unknown>(
        `${this.apiBaseUrl}/api/saisie-workflows/claim`,
        {},
        {
          params: {
            resource: VISITE_WORKFLOW_RESOURCE,
            recordId: String(recordId),
            feature: VISITE_WORKFLOW_FEATURE_SUBMIT,
          },
        },
      )
      .subscribe({
        next: () => this.reload(),
        error: () => this.reload(),
      });
  }

  private readWorkflowStatut(row: CentralRow): string | null {
    const raw = row.workflowStatut;
    if (typeof raw !== 'string' || !raw.trim()) {
      return null;
    }
    return raw.trim();
  }

  private isPointsWorkflowEditable(row: CentralRow): boolean {
    if (this.mode !== 'conseiller') {
      return true;
    }
    const editable = row.workflowEditable;
    if (typeof editable === 'boolean') {
      return editable;
    }
    return true;
  }

  private onError(err: unknown): void {
    this.loading = false;
    this.errorMessage = this.formatError(err);
  }

  private apiPath(): string {
    return API_PATH_BY_MODE[this.mode];
  }

  private findSingleSuiviTarget(): VisiteRow | null {
    const candidates = this.filterAlphaId !== ''
      ? this.rows.filter((row) => this.alphaId(row) === Number(this.filterAlphaId))
      : this.filteredRows;
    return candidates.length === 1 ? candidates[0] : null;
  }

  private centralSortKey(row: CentralRow): string {
    const sourceOrder = row.centralSource === 'Coordonnateur' ? '1' : row.centralSource === 'IEPP' ? '2' : '3';
    return `${this.alphaLabel(row)}-${sourceOrder}-${String(row.id ?? '').padStart(8, '0')}`;
  }

  private emptyForm(): VisitePayload {
    return {
      mode: null,
      idAlpha: null,
      idPeriodeActivite: null,
      idNiveauAlpha: null,
      maitriseSeanceLecture: null,
      maitriseSeanceEcriture: null,
      maitriseSeanceCalcul: null,
      maitriseSeanceCvc: null,
      nombreVisiteRealiseParConseiller: null,
      nombreBulletinEffectueParConseiller: null,
      nombreVisiteConseillerSuperviseurEffectue: null,
      nombreReunionBilanConseillerSuperviseur: null,
      nombreVisiteEffectueParIepp: null,
      nombreReunionPointActiviteAlpha: null,
    };
  }

  private toPayload(row: VisiteRow): VisitePayload {
    return {
      ...this.emptyForm(),
      idAlpha: this.alphaId(row),
      idPeriodeActivite: row.periodeActivite?.id ?? null,
      idNiveauAlpha: row.niveauAlpha?.id ?? null,
      maitriseSeanceLecture: row.maitriseSeanceLecture ?? null,
      maitriseSeanceEcriture: row.maitriseSeanceEcriture ?? null,
      maitriseSeanceCalcul: row.maitriseSeanceCalcul ?? null,
      maitriseSeanceCvc: row.maitriseSeanceCvc ?? null,
      nombreVisiteRealiseParConseiller: row.nombreVisiteRealiseParConseiller ?? null,
      nombreBulletinEffectueParConseiller: row.nombreBulletinEffectueParConseiller ?? null,
      nombreVisiteConseillerSuperviseurEffectue: row.nombreVisiteConseillerSuperviseurEffectue ?? null,
      nombreReunionBilanConseillerSuperviseur: row.nombreReunionBilanConseillerSuperviseur ?? null,
      nombreVisiteEffectueParIepp: row.nombreVisiteEffectueParIepp ?? null,
      nombreReunionPointActiviteAlpha: row.nombreReunionPointActiviteAlpha ?? null,
    };
  }

  private normalizePayload(payload: VisitePayload): VisitePayload {
    return {
      ...payload,
      mode: payload.mode ?? null,
      idAlpha: this.toNumberOrNull(payload.idAlpha),
      idPeriodeActivite: this.toNumberOrNull(payload.idPeriodeActivite),
      idNiveauAlpha: this.toNumberOrNull(payload.idNiveauAlpha),
      maitriseSeanceLecture: this.normalizeMaitriseResponse(payload.maitriseSeanceLecture),
      maitriseSeanceEcriture: this.normalizeMaitriseResponse(payload.maitriseSeanceEcriture),
      maitriseSeanceCalcul: this.normalizeMaitriseResponse(payload.maitriseSeanceCalcul),
      maitriseSeanceCvc: this.normalizeMaitriseResponse(payload.maitriseSeanceCvc),
      nombreVisiteRealiseParConseiller: this.toNumberOrNull(payload.nombreVisiteRealiseParConseiller),
      nombreBulletinEffectueParConseiller: this.toNumberOrNull(payload.nombreBulletinEffectueParConseiller),
      nombreVisiteConseillerSuperviseurEffectue: this.toNumberOrNull(payload.nombreVisiteConseillerSuperviseurEffectue),
      nombreReunionBilanConseillerSuperviseur: this.toNumberOrNull(payload.nombreReunionBilanConseillerSuperviseur),
      nombreVisiteEffectueParIepp: this.toNumberOrNull(payload.nombreVisiteEffectueParIepp),
      nombreReunionPointActiviteAlpha: this.toNumberOrNull(payload.nombreReunionPointActiviteAlpha),
    };
  }

  private toApiPayload(payload: VisitePayload): Partial<VisitePayload> {
    if (this.formMode === 'suivi' && this.mode === 'iepp') {
      return {
        idAlpha: payload.idAlpha,
        idPeriodeActivite: payload.idPeriodeActivite,
        idNiveauAlpha: payload.idNiveauAlpha,
        nombreVisiteEffectueParIepp: payload.nombreVisiteEffectueParIepp,
        nombreReunionPointActiviteAlpha: payload.nombreReunionPointActiviteAlpha,
      };
    }
    if (this.formMode === 'suivi' && this.mode === 'superviseur') {
      return {
        idAlpha: payload.idAlpha,
        idPeriodeActivite: payload.idPeriodeActivite,
        idNiveauAlpha: payload.idNiveauAlpha,
        nombreVisiteConseillerSuperviseurEffectue: payload.nombreVisiteConseillerSuperviseurEffectue,
        nombreReunionBilanConseillerSuperviseur: payload.nombreReunionBilanConseillerSuperviseur,
      };
    }
    return payload;
  }

  private normalizeMaitriseResponse(value: unknown): MaitriseResponse | null {
    if (value === 'BONNE' || value === 'MOYENNE' || value === 'INSUFFISANT') {
      return value;
    }
    const normalized = String(value ?? '').trim().toUpperCase();
    if (normalized === 'OUI') return 'BONNE';
    if (normalized === 'NON' || normalized === 'MAUVAISE') return 'INSUFFISANT';
    return normalized === 'BONNE' || normalized === 'MOYENNE' || normalized === 'INSUFFISANT' ? normalized : null;
  }

  private maitriseDisplayValue(value: unknown): string {
    const normalized = this.normalizeMaitriseResponse(value);
    if (normalized === 'BONNE') return 'Bonne';
    if (normalized === 'MOYENNE') return 'Moyenne';
    if (normalized === 'INSUFFISANT') return 'Insuffisant';
    return value ? String(value) : '—';
  }

  private toNumberOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  private formatError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const message = typeof err.error?.message === 'string' ? err.error.message : '';
      return message ? `Erreur serveur: ${err.status} ${err.statusText} — ${message}` : `Erreur serveur: ${err.status} ${err.statusText}`;
    }
    return err instanceof Error ? err.message : 'Erreur inconnue';
  }
}
