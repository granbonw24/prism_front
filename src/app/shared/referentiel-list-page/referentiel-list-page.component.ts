import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { Component, EventEmitter, Inject, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  WORKFLOW_DEEP_LINK_RESOURCE_PARAM,
  clearWorkflowDeepLinkQueryParams,
  readWorkflowDeepLinkRecordId,
  readWorkflowDeepLinkTab,
} from '@core/workflow/workflow-deep-link.util';
import { Observable, Subscription } from 'rxjs';
import { finalize, map } from 'rxjs/operators';
import type { ReferentielFormField } from '@core/config/referentiel-form.types';
import { filterVisibleListColumns } from '@core/config/list-column-visibility';
import { resolveColumnHeaderLabel } from '@core/config/referentiel-column-labels';
import {
  canSeeConseillerAuteur,
  canSeeCentralValidateur,
  canSeeCoordonnateurAuteur,
  canSeeSuperviseurValidateur,
} from '@core/saisie/saisie-auteur-visibility.util';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import { formatHttpError } from '@core/utils/http-error.util';
import { ConfirmDeleteComponent } from '@shared/confirm-delete/confirm-delete.component';
import { MenaRowActionButtonComponent } from '@shared/mena-row-action-button/mena-row-action-button.component';
import { MenaSearchableSelectComponent } from '@shared/mena-searchable-select/mena-searchable-select.component';
import {
  MenaSelectOption,
  sortByLabel,
  refEntityLabelForSelect,
  toMenaSelectOptionsFromPairs,
} from '@shared/mena-searchable-select/mena-select-options.util';
import { AuthService } from '@services/auth.service';
import type { MenuContextDashboardModule } from '@models/context-dashboard';
import { MenaContextDashboardComponent } from '@shared/mena-context-dashboard/mena-context-dashboard.component';
import {
  MenaRecordDetailField,
  MenaRecordDetailModalComponent,
} from '@shared/mena-record-detail-modal/mena-record-detail-modal.component';
import { MenaSaisieWorkflowHistoryModalComponent } from '@shared/mena-saisie-workflow-history-modal/mena-saisie-workflow-history-modal.component';
import { MenaLoadingComponent } from '@shared/mena-loading/mena-loading.component';
import { MenaWorkflowQueueToolbarComponent } from '@shared/mena-workflow-queue-toolbar/mena-workflow-queue-toolbar.component';
import {
  collectConseillerFilterOptions,
  readWorkflowQueueTab,
  resolveRowCentreId,
  resolveRowConseillerLogin,
  rowMatchesWorkflowTab,
  type WorkflowQueueTab,
} from '@core/workflow/workflow-queue.util';
import {
  actsAsWorkflowValidator,
  canShowWorkflowMutatingActions,
  isSubordinateWorkflowEditable,
} from '@core/workflow/workflow-row-actions.util';
import {
  workflowStatusBadgeClass,
  workflowStatusLabel as sharedWorkflowStatusLabel,
} from '@core/workflow/workflow-status-display.util';
import {
  groupEffectifNumericParts,
  type EffectifFieldGroup,
} from '@features/apprenant/effectif/effectif-field-groups.util';
import {
  effectifCoherenceViolations,
  effectifFieldGender,
  effectifSubsetViolations,
  isEffectifGenderPartitionPart,
  isIvoirienKey,
  isNonIvoirienKey,
} from '@features/apprenant/effectif/effectif-field-gender.util';
import { confirmEditOfOtherAuthor } from '@core/workflow/other-author-edit-confirm.util';

/**
 * Paramètres pour les listes déroulantes « centre » (API paginée).
 * Plafonné comme côté serveur (PageableUtils.MAX_PAGE_SIZE = 2000).
 */
/**
 * Sélecteurs de centre (alpha / cec / cp / sie) : première page seulement, la suite par recherche serveur
 * ({@link ReferentielListPageComponent.centreRemoteSearch}). Auparavant : jusqu'à 2000 centres, tronqué au-delà.
 */
const CENTRE_OPTIONS_PAGE_PARAMS = { page: '0', size: '20', sort: 'id,asc' };
const CENTRE_OPTIONS_PATH_ROOTS = new Set(['/api/alpha', '/api/cec', '/api/cp', '/api/sie']);

type WorkflowStatus =
  | 'BROUILLON'
  | 'SOUMIS'
  | 'VALIDEE_COORDONNATEUR'
  | 'VALIDEE_SUPERVISEUR'
  | 'VALIDEE_CENTRALE'
  | 'REJETE'
  | 'RETOURNE';

type WorkflowDecisionAction = 'rejeter' | 'retourner';

/** Valeur texte d'un chemin pointé dans une ligne d'API (ex. `departement.libelle`). */
function optionDetailValue(row: Record<string, unknown>, path: string): string | null {
  let cur: unknown = row;
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' && cur.trim() ? cur.trim() : typeof cur === 'number' ? String(cur) : null;
}

@Component({
  selector: 'app-referentiel-list-page',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    ConfirmDeleteComponent,
    MenaRowActionButtonComponent,
    MenaSearchableSelectComponent,
    MenaContextDashboardComponent,
    MenaRecordDetailModalComponent,
    MenaSaisieWorkflowHistoryModalComponent,
    MenaWorkflowQueueToolbarComponent,
    MenaLoadingComponent,
  ],
  templateUrl: './referentiel-list-page.component.html',
  styleUrl: './referentiel-list-page.component.css',
})
export class ReferentielListPageComponent implements OnInit, OnDestroy, OnChanges {
  @Input() inputTitle?: string;
  /** Texte d’aide sous le titre (ex. périmètre métier Alpha uniquement). */
  @Input() inputSubtitle?: string;
  @Input() inputApiPath?: string;
  @Input() inputPermissionFeature?: string | null;
  @Input() inputWorkflowFeature?: string | null;
  @Input() inputCreateFields?: ReferentielFormField[];
  @Input() addFormContextLabel?: string;
  @Input() addFormContextOptions?: Array<{ value: string; label: string }>;
  @Input() addFormContextValue?: string;
  @Output() addFormContextValueChange = new EventEmitter<string>();

  /**
   * Colonnes affichées dans le tableau (ordre conservé). Si absent, comportement par défaut
   * (échantillon des clés API, max 18). Les autres champs restent visibles dans le formulaire détail.
   */
  @Input() inputListColumnKeys?: string[];
  /**
   * Formulaire modal « effectif » : champs non numériques en 2 colonnes, effectifs en 3 colonnes
   * avec zone interne défilante (voir menus Apprenant / effectif centre).
   */
  @Input() inputEffectifDenseForm = false;
  /** Menus multi-types (Alpha / CEC / CP / SIE) : sélecteur « Type de centre » visible dans la page. */
  @Input() inputShowToolbarCentreTypeFilter = false;
  /** Module métier pour le mini tableau de bord contextuel (API). */
  @Input() inputContextDashboardModule?: MenuContextDashboardModule;
  @Input() inputContextDashboardSubModule?: string;
  @Input() inputContextDashboardAlwaysVisible = false;
  /** Type de centre forcé (ex. passage Alpha uniquement). */
  @Input() inputContextDashboardCentreType?: string;

  title = '';
  subtitle = '';
  apiPath = '';
  permissionFeature: string | null = null;
  workflowFeature: string | null = null;
  createFields: ReferentielFormField[] = [];
  /** Layout effectif mis en cache à l’ouverture du formulaire (évite de recréer les inputs à chaque frappe). */
  private effectifFormLayoutKey = '';
  cachedFormFieldsNonNumeric: ReferentielFormField[] = [];
  cachedFormFieldsNumericTotals: ReferentielFormField[] = [];
  cachedFormFieldsNumericGroups: EffectifFieldGroup[] = [];
  contextDashboardModule: MenuContextDashboardModule | null = null;
  contextDashboardSubModule = '';
  contextDashboardAlwaysVisible = false;
  /** Surcharges libellés colonnes (route `data.columnLabels`). */
  columnLabels: Record<string, string> = {};
  loading = false;
  errorMessage: string | null = null;
  rows: Record<string, unknown>[] = [];
  columns: string[] = [];
  lastSyncedAt: Date | null = null;
  successMessage: string | null = null;

  /** Filtre texte client sur les colonnes affichées */
  listFilter = '';
  workflowQueueTab: WorkflowQueueTab = 'ACTION';
  workflowFilterCentreId: number | '' = '';
  workflowFilterConseiller = '';
  listPageIndex = 0;
  listPageSize = 20;
  readonly listPageSizeOptions = [10, 20, 50, 100, 200];

  /**
   * Colonne booléenne détectée (ex. etatAnneeScolaire, etatCampagne) pour la carte répartition ;
   * null si aucun champ pertinent dans les données.
   */
  etatStatsColumn: string | null = null;

  /** Modal formulaire création / édition */
  formModalOpen = false;
  formMode: 'create' | 'edit' = 'create';
  /** Identifiant pour PUT / DELETE (souvent `id` dans le JSON liste) */
  editingId: string | number | null = null;
  recordForm: FormGroup | null = null;
  formSubmitting = false;
  formError: string | null = null;

  /** Modal confirmation suppression */
  deleteModalOpen = false;
  deleteTargetId: string | number | null = null;
  deleteTargetLabel = '';
  deleteSubmitting = false;
  deleteError: string | null = null;
  workflowSubmittingId: string | number | null = null;
  workflowDecisionOpen = false;
  workflowDecisionAction: WorkflowDecisionAction | null = null;
  workflowDecisionTarget: Record<string, unknown> | null = null;
  workflowDecisionText = '';
  workflowDecisionError: string | null = null;
  detailModalOpen = false;
  detailLoading = false;
  detailFields: MenaRecordDetailField[] = [];
  detailSubtitle = '';
  detailRecordId: number | string | null = null;
  /** Ligne source du détail (actions workflow dans la modale). */
  detailSourceRow: Record<string, unknown> | null = null;
  historyOpen = false;
  fieldOptions: Record<string, Array<{ value: string | number; label: string }>> = {};

  /** Évite de relancer les GET d’options quand le cache est déjà rempli par l’API. */
  private readonly fieldOptionsApiLoaded = new Set<string>();
  /** Valeurs auto (année scolaire active, etc.) mémorisées après 1er chargement. */
  private readonly autoSelectResolved = new Map<string, string | number>();
  /** Clés des selects dont les options API sont en cours de chargement. */
  private readonly fieldOptionsLoadingKeys = new Set<string>();
  /**
   * Libellés issus des objets référence de la ligne en édition (évite d’afficher un nu­mérique seul
   * avant/arrière chargement de la liste complète).
   */
  private optionSeeds: Record<string, { value: string | number; label: string }> = {};

  private dataSub?: Subscription;
  private loadSub?: Subscription;
  private optionSubs: Subscription[] = [];
  /** Clés utilisées pour le filtre texte (toutes les colonnes « métier », pas seulement l’affichage). */
  private filterableKeys: string[] = [];
  private routeListColumnKeys?: string[];
  private workflowDeepLinkPending = true;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly fb: FormBuilder,
    readonly auth: AuthService,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
  ) {}

  ngOnInit(): void {
    this.dataSub = this.route.data.subscribe((data) => {
      const routeTitle = (data['title'] as string) ?? 'Référentiel';
      const routeSubtitle = (data['subtitle'] as string) ?? '';
      const routeApiPath = (data['apiPath'] as string) ?? '';
      const routePermissionFeature = (data['permissionFeature'] as string | null | undefined) ?? null;
      const routeWorkflowFeature = (data['workflowFeature'] as string | null | undefined) ?? null;
      const routeCreateFields = (data['createFields'] as ReferentielFormField[]) ?? [];
      const routeColumnLabels = (data['columnLabels'] as Record<string, string>) ?? {};
      const routeListColumnKeys = (data['listColumnKeys'] as string[] | undefined) ?? undefined;
      const routeDashModule = (data['contextDashboardModule'] as MenuContextDashboardModule | undefined) ?? undefined;
      const routeDashSub = (data['contextDashboardSubModule'] as string | undefined) ?? '';
      const routeDashAlways = (data['contextDashboardAlwaysVisible'] as boolean | undefined) ?? false;
      this.title = this.inputTitle ?? routeTitle;
      this.subtitle = this.inputSubtitle ?? routeSubtitle;
      this.apiPath = this.inputApiPath ?? routeApiPath;
      this.permissionFeature = this.inputPermissionFeature ?? routePermissionFeature;
      this.workflowFeature = this.inputWorkflowFeature ?? routeWorkflowFeature;
      this.createFields =
        this.inputCreateFields != null ? this.inputCreateFields : routeCreateFields;
      this.columnLabels = routeColumnLabels;
      this.routeListColumnKeys = routeListColumnKeys;
      this.syncContextDashboardConfig(routeDashModule, routeDashSub, routeDashAlways);
      this.fetch();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Toujours synchroniser les @Input (le 1er ngOnChanges a lieu avant ngOnInit / route.data).
    this.syncInputsFromParent();
    if (!this.dataSub) {
      return;
    }
    if (changes['inputCreateFields'] || changes['inputEffectifDenseForm']) {
      if (changes['inputCreateFields']) {
        this.fieldOptions = {};
        this.fieldOptionsApiLoaded.clear();
      }
      this.effectifFormLayoutKey = '';
      this.refreshEffectifFormLayout();
      if (this.formModalOpen && this.hasCreateForm) {
        const preserved = this.recordForm?.getRawValue() as Record<string, unknown> | undefined;
        this.recordForm = this.buildRecordForm(preserved);
        this.loadFieldOptions();
        this.ensureAutoSelectedFields();
      }
    }
    // Recharger la liste seulement si l’API change (ex. Alpha → CP), pas à chaque
    // bascule d’input annexe — évite de verrouiller le sélecteur « Type de centre ».
    if (changes['inputApiPath']) {
      this.clearListFilter();
      this.fetch();
    }
  }

  /** Aligne titre, apiPath et champs formulaire sur les @Input du parent (composant imbriqué). */
  private syncInputsFromParent(): void {
    if (this.inputTitle != null) this.title = this.inputTitle;
    if (this.inputSubtitle != null) this.subtitle = this.inputSubtitle;
    if (this.inputApiPath != null) this.apiPath = this.inputApiPath;
    if (this.inputPermissionFeature !== undefined) this.permissionFeature = this.inputPermissionFeature;
    if (this.inputWorkflowFeature !== undefined) this.workflowFeature = this.inputWorkflowFeature;
    if (this.inputCreateFields != null) this.createFields = this.inputCreateFields;
    this.syncContextDashboardConfig();
  }

  private syncContextDashboardConfig(
    routeModule?: MenuContextDashboardModule,
    routeSubModule?: string,
    routeAlwaysVisible?: boolean,
  ): void {
    const mod = this.inputContextDashboardModule ?? routeModule ?? null;
    this.contextDashboardModule = mod ?? null;
    this.contextDashboardSubModule =
      this.inputContextDashboardSubModule ?? routeSubModule ?? '';
    this.contextDashboardAlwaysVisible =
      this.inputContextDashboardAlwaysVisible || (routeAlwaysVisible ?? false);
  }

  contextCentreTypeForDash(): string | undefined {
    const forced = (this.inputContextDashboardCentreType ?? '').trim();
    if (forced) {
      return forced.toUpperCase();
    }
    if (!this.inputShowToolbarCentreTypeFilter) {
      return undefined;
    }
    const v = (this.addFormContextValue ?? '').trim().toLowerCase();
    if (!v) {
      return undefined;
    }
    const map: Record<string, string> = {
      alpha: 'ALPHA',
      cec: 'CEC',
      cp: 'CP',
      sie: 'SIE',
    };
    return map[v] ?? v.toUpperCase();
  }

  onAddFormContextChange(ev: Event): void {
    const target = ev.target as HTMLSelectElement | null;
    const v = String(target?.value ?? '').trim();
    if (!v) return;
    this.addFormContextValueChange.emit(v);
  }

  onAddFormContextValueChange(value: string | number | boolean | null): void {
    const v = String(value ?? '').trim();
    if (!v) return;
    this.addFormContextValueChange.emit(v);
  }

  menaContextOptions() {
    return toMenaSelectOptionsFromPairs(this.addFormContextOptions ?? []);
  }

  private readonly centreSearchFns = new Map<string, (q: string) => Observable<MenaSelectOption[]>>();

  /**
   * Recherche serveur pour les sélecteurs de centre (undefined pour les autres champs) : les centres trouvés
   * rejoignent les options du champ (libellé de la valeur choisie, auto-sélection inchangée).
   */
  centreRemoteSearch(field: ReferentielFormField): ((q: string) => Observable<MenaSelectOption[]>) | undefined {
    const optPath = field.optionsApiPath ?? '';
    const pathRoot = optPath.split('?')[0] ?? optPath;
    if (field.type !== 'select' || field.options?.length || !CENTRE_OPTIONS_PATH_ROOTS.has(pathRoot)) {
      return undefined;
    }
    const cacheKey = this.optionsCacheKey(field);
    let fn = this.centreSearchFns.get(cacheKey);
    if (!fn) {
      fn = (q: string) =>
        this.http
          .get<unknown>(`${this.apiBaseUrl}${pathRoot}`, {
            params: { ...CENTRE_OPTIONS_PAGE_PARAMS, ...this.parseOptionsQueryParams(optPath), ...(q ? { q } : {}) },
          })
          .pipe(
            map((body) => {
              const found = unwrapListBody(body)
                .map((row) => this.toOption(field, row as Record<string, unknown>))
                .filter((x): x is { value: string | number; label: string } => x != null);
              const cur = this.fieldOptions[cacheKey] ?? [];
              const extra = found.filter((o) => !cur.some((c) => String(c.value) === String(o.value)));
              if (extra.length) {
                this.fieldOptions[cacheKey] = [...cur, ...extra];
              }
              return toMenaSelectOptionsFromPairs(sortByLabel(found, (o) => o.label));
            }),
          );
      this.centreSearchFns.set(cacheKey, fn);
    }
    return fn;
  }

  /**
   * Modification : le centre de la fiche peut être hors de la première page d'options. Chargement ciblé
   * (?id=) enregistré comme amorce, fusionnée par les deux chemins de {@link loadFieldOptions}.
   */
  private ensureCentreValueOptions(): void {
    for (const field of this.fieldsForForm) {
      if (!this.centreRemoteSearch(field)) continue;
      const cacheKey = this.optionsCacheKey(field);
      const value = this.recordForm?.get(field.key)?.value;
      if (value == null || value === '' || this.optionSeeds[cacheKey]) continue;
      if ((this.fieldOptions[cacheKey] ?? []).some((o) => String(o.value) === String(value))) continue;
      const optPath = field.optionsApiPath ?? '';
      const pathRoot = optPath.split('?')[0] ?? optPath;
      const sub = this.http
        .get<unknown>(`${this.apiBaseUrl}${pathRoot}`, { params: { page: '0', size: '1', id: String(value) } })
        .subscribe({
          next: (body) => {
            const row = unwrapListBody(body)[0] as Record<string, unknown> | undefined;
            const opt = row ? this.toOption(field, row) : null;
            if (opt && !this.optionSeeds[cacheKey]) {
              this.optionSeeds[cacheKey] = opt;
              this.mergeSeedIntoFieldOptions(cacheKey);
            }
          },
          error: () => undefined,
        });
      this.optionSubs.push(sub);
    }
  }

  menaFieldOptions(field: ReferentielFormField) {
    return toMenaSelectOptionsFromPairs(this.getFieldOptions(field));
  }

  /** Libellé affiché pour un select en lecture seule (année scolaire / campagne). */
  selectFieldDisplayLabel(field: ReferentielFormField): string {
    const raw = this.recordForm?.get(field.key)?.value;
    if (raw === null || raw === undefined || raw === '') {
      return this.isFieldOptionsLoading(field) ? 'Chargement…' : '—';
    }
    const opts = this.getFieldOptions(field);
    const found = opts.find((o) => String(o.value) === String(raw));
    return found?.label ?? String(raw);
  }

  isFieldOptionsLoading(field: ReferentielFormField): boolean {
    if (field.type !== 'select' || field.options?.length || !field.optionsApiPath) {
      return false;
    }
    return this.fieldOptionsLoadingKeys.has(this.optionsCacheKey(field));
  }

  ngOnDestroy(): void {
    this.dataSub?.unsubscribe();
    this.loadSub?.unsubscribe();
    for (const s of this.optionSubs) s.unsubscribe();
  }

  get hasCreateForm(): boolean {
    return this.fieldsForForm.length > 0;
  }

  /** Champs formulaire hors clé technique `id` (réservée à la BD / URL). */
  get fieldsForForm(): ReferentielFormField[] {
    return this.createFields.filter((f) => f.key !== 'id');
  }

  /** Mise en page dense effectif : tout sauf les compteurs numériques. */
  get formFieldsNonNumeric(): ReferentielFormField[] {
    return this.fieldsForForm.filter((f) => f.type !== 'number' && !f.hidden);
  }

  /** Totaux d’effectif (saisis en tête). */
  get formFieldsNumericTotals(): ReferentielFormField[] {
    return this.fieldsForForm.filter((f) => f.type === 'number' && !f.hidden && this.isEffectifTotalField(f));
  }

  /** Rubriques numériques (hors total) — grille détaillée. */
  get formFieldsNumeric(): ReferentielFormField[] {
    return this.fieldsForForm.filter((f) => f.type === 'number' && !f.hidden && !this.isEffectifTotalField(f));
  }

  get formFieldsNumericTotalsH(): ReferentielFormField[] {
    return this.formFieldsNumericTotals.filter((f) => effectifFieldGender(f.key) === 'H');
  }

  get formFieldsNumericTotalsF(): ReferentielFormField[] {
    return this.formFieldsNumericTotals.filter((f) => effectifFieldGender(f.key) === 'F');
  }

  get formFieldsNumericPartsH(): ReferentielFormField[] {
    return this.formFieldsNumeric.filter((f) =>
      isEffectifGenderPartitionPart(f, this.fieldsForForm),
    ).filter((f) => effectifFieldGender(f.key) === 'H');
  }

  get formFieldsNumericPartsF(): ReferentielFormField[] {
    return this.formFieldsNumeric.filter((f) =>
      isEffectifGenderPartitionPart(f, this.fieldsForForm),
    ).filter((f) => effectifFieldGender(f.key) === 'F');
  }

  /** Contrôle séparé H / F lorsqu’il y a au moins un total de chaque. */
  get hasEffectifGenderTotals(): boolean {
    return this.formFieldsNumericTotalsH.length > 0 && this.formFieldsNumericTotalsF.length > 0;
  }

  /** Champs visibles du formulaire classique (hors champs auto / techniques). */
  get formFieldsVisible(): ReferentielFormField[] {
    return this.fieldsForForm.filter((f) => !f.hidden);
  }

  get hasEffectifTotalControl(): boolean {
    return this.inputEffectifDenseForm && this.formFieldsNumericTotals.length > 0 && this.formFieldsNumeric.length > 0;
  }

  /** Champs figés (référentiels auto, jamais les totaux H/F). */
  isFieldReadOnly(field: ReferentielFormField): boolean {
    return field.readOnly === true;
  }

  /** Après un refus d'enregistrement : amène le message d'erreur (haut du formulaire) à l'écran. */
  private scrollToFormError(): void {
    setTimeout(() => {
      document
        .querySelector('.mena-modal.show .alert-danger, .modal.show .alert-danger')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  /**
   * Indique un formulaire d'effectif encore incohérent. N'est plus utilisé pour désactiver « Enregistrer » :
   * le clic doit rester possible pour afficher les contrôles en rouge (ils sont masqués pendant la saisie).
   */
  get effectifSubmitBlockedBySum(): boolean {
    if (!this.inputEffectifDenseForm) {
      return false;
    }
    if (this.hasEffectifTotalControl && !this.effectifSumMatches) {
      return true;
    }
    return this.effectifCoherenceMessages.length > 0;
  }

  /** Contrôles ivoirien / non-ivoirien / handicap (live, mêmes règles que l’API). */
  get effectifCoherenceMessages(): string[] {
    if (!this.inputEffectifDenseForm || !this.recordForm) {
      return [];
    }
    return effectifCoherenceViolations(
      this.recordForm.getRawValue() as Record<string, unknown>,
      this.fieldsForForm,
    );
  }

  get effectifChecksOk(): boolean {
    if (!this.hasEffectifTotalControl) {
      return this.effectifCoherenceMessages.length === 0;
    }
    return this.effectifSumMatches && this.effectifCoherenceMessages.length === 0;
  }

  /**
   * Vrai après un clic sur Enregistrer : les contrôles en erreur s'affichent alors en rouge.
   * Avant, pendant la saisie des totaux, on n'affiche qu'une progression neutre (retour de tests :
   * « lors de la saisie des effectifs totaux, cela affiche déjà les alertes en rouge »).
   */
  effectifValidationRevealed = false;

  /** Erreurs visibles : après Enregistrer, ou dès que la répartition est complète mais incohérente. */
  get showEffectifErrors(): boolean {
    if (this.effectifChecksOk) {
      return false;
    }
    return this.effectifValidationRevealed || this.effectifSumMatches;
  }

  get effectifPartitionLabel(): string {
    const parts = [...this.formFieldsNumericPartsH, ...this.formFieldsNumericPartsF];
    if (parts.some((f) => isIvoirienKey(f.key) || isNonIvoirienKey(f.key))) {
      return 'Ivoirien + non-ivoirien';
    }
    return 'Tranches d’âge';
  }

  /** Somme live des rubriques saisies. */
  get effectifPartsSum(): number {
    return this.sumFormNumberFields(this.formFieldsNumeric);
  }

  /** Cible : somme des champs « Effectif total ». */
  get effectifTotalTarget(): number {
    return this.sumFormNumberFields(this.formFieldsNumericTotals);
  }

  get effectifPartsSumH(): number {
    return this.sumFormNumberFields(this.formFieldsNumericPartsH);
  }

  get effectifPartsSumF(): number {
    return this.sumFormNumberFields(this.formFieldsNumericPartsF);
  }

  get effectifTotalTargetH(): number {
    return this.sumFormNumberFields(this.formFieldsNumericTotalsH);
  }

  get effectifTotalTargetF(): number {
    return this.sumFormNumberFields(this.formFieldsNumericTotalsF);
  }

  get effectifRemainder(): number {
    return this.effectifTotalTarget - this.effectifPartsSum;
  }

  get effectifRemainderH(): number {
    return this.effectifTotalTargetH - this.effectifPartsSumH;
  }

  get effectifRemainderF(): number {
    return this.effectifTotalTargetF - this.effectifPartsSumF;
  }

  get effectifSumMatchesH(): boolean {
    return this.effectifPartsSumH === this.effectifTotalTargetH;
  }

  get effectifSumMatchesF(): boolean {
    return this.effectifPartsSumF === this.effectifTotalTargetF;
  }

  get effectifSumMatches(): boolean {
    if (!this.hasEffectifTotalControl) {
      return true;
    }
    if (this.hasEffectifGenderTotals) {
      return this.effectifSumMatchesH && this.effectifSumMatchesF;
    }
    return this.effectifPartsSum === this.effectifTotalTarget;
  }

  trackByFieldKey(_index: number, field: ReferentielFormField): string {
    return field.key;
  }

  trackByEffectifGroupId(_index: number, group: EffectifFieldGroup): string {
    return group.id;
  }

  private static readonly INTEGER_FIELD_NAV_KEYS = new Set([
    'Backspace',
    'Delete',
    'Tab',
    'Escape',
    'Enter',
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
  ]);

  /** Bloque toute touche non numérique (effectifs entiers). */
  onIntegerFieldKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (ReferentielListPageComponent.INTEGER_FIELD_NAV_KEYS.has(event.key)) {
      return;
    }
    if (/^\d$/.test(event.key)) {
      return;
    }
    event.preventDefault();
  }

  /** Nettoie saisie / collage (lettres, symboles interdits). */
  onIntegerFieldInput(event: Event, fieldKey: string): void {
    const input = event.target as HTMLInputElement;
    const cleaned = input.value.replace(/\D/g, '');
    if (input.value !== cleaned) {
      this.patchIntegerFieldValue(fieldKey, cleaned);
    }
  }

  onIntegerFieldPaste(event: ClipboardEvent, fieldKey: string): void {
    event.preventDefault();
    if (!this.recordForm) {
      return;
    }
    const input = event.target as HTMLInputElement;
    const pasted = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const merged = `${input.value.slice(0, start)}${pasted}${input.value.slice(end)}`.replace(/\D/g, '');
    this.patchIntegerFieldValue(fieldKey, merged);
  }

  private patchIntegerFieldValue(fieldKey: string, raw: string): void {
    const ctrl = this.recordForm?.get(fieldKey);
    if (!ctrl) {
      return;
    }
    if (raw === '') {
      ctrl.setValue('');
      return;
    }
    const n = Number(raw);
    ctrl.setValue(Number.isFinite(n) ? n : '');
  }

  /** Carte actifs / inactifs : uniquement si une colonne d’état booléenne est détectée. */
  get hasEtatStats(): boolean {
    return !this.loading && this.etatStatsColumn != null;
  }

  get hasActiveFilter(): boolean {
    return (
      !!this.listFilter?.trim() ||
      this.workflowFilterCentreId !== '' ||
      !!this.workflowFilterConseiller
    );
  }

  get workflowCentreFilterOptions(): Array<{ value: number | ''; label: string }> {
    const map = new Map<number, string>();
    for (const row of this.rows) {
      const id = resolveRowCentreId(row);
      if (id == null) {
        continue;
      }
      const alpha = row['alpha'] as { code?: string; libelle?: string } | null | undefined;
      const label =
        [alpha?.code, alpha?.libelle].filter(Boolean).join(' — ') || `Centre #${id}`;
      map.set(id, label);
    }
    return [
      { value: '' as const, label: 'Tous les centres' },
      ...[...map.entries()]
        .sort((a, b) => a[1].localeCompare(b[1], 'fr'))
        .map(([value, label]) => ({ value, label })),
    ];
  }

  get workflowConseillerFilterOptions() {
    return collectConseillerFilterOptions(this.rows);
  }

  get canGoPrevListPage(): boolean {
    return this.currentListPageIndex > 0;
  }

  get canGoNextListPage(): boolean {
    return this.currentListPageIndex < this.listPageCount - 1;
  }

  get filteredRows(): Record<string, unknown>[] {
    let base = this.rows;
    if (this.hasWorkflow) {
      base = base.filter((row) => {
        const tab = readWorkflowQueueTab(row);
        if (!tab) {
          return true;
        }
        return rowMatchesWorkflowTab(row, this.workflowQueueTab);
      });
      if (this.workflowFilterCentreId !== '') {
        const centreId = Number(this.workflowFilterCentreId);
        base = base.filter((row) => resolveRowCentreId(row) === centreId);
      }
      if (this.workflowFilterConseiller) {
        const c = this.workflowFilterConseiller;
        base = base.filter((row) => resolveRowConseillerLogin(row) === c);
      }
    }
    const q = this.listFilter.trim().toLowerCase();
    if (!q) {
      return base;
    }
    return base.filter((row) => this.rowMatchesFilter(row, q));
  }

  onWorkflowQueueTabChange(tab: WorkflowQueueTab): void {
    this.workflowQueueTab = tab;
    this.resetListPage();
  }

  clearWorkflowQueueFilters(): void {
    this.workflowFilterCentreId = '';
    this.workflowFilterConseiller = '';
    this.resetListPage();
  }

  get filteredRowCount(): number {
    return this.filteredRows.length;
  }

  get listPageCount(): number {
    return Math.max(1, Math.ceil(this.filteredRowCount / this.listPageSize));
  }

  get currentListPageIndex(): number {
    return Math.min(Math.max(this.listPageIndex, 0), this.listPageCount - 1);
  }

  get listPageStart(): number {
    return this.filteredRowCount === 0 ? 0 : this.currentListPageIndex * this.listPageSize;
  }

  get listPageEnd(): number {
    return Math.min(this.listPageStart + this.listPageSize, this.filteredRowCount);
  }

  get pagedRows(): Record<string, unknown>[] {
    return this.filteredRows.slice(this.listPageStart, this.listPageEnd);
  }

  get countEtatActif(): number {
    const k = this.etatStatsColumn;
    if (!k) {
      return 0;
    }
    return this.rows.filter((row) => this.isTruthyEtat(row[k])).length;
  }

  get countEtatInactif(): number {
    const k = this.etatStatsColumn;
    if (!k) {
      return 0;
    }
    return this.rows.filter((row) => this.isFalsyEtat(row[k])).length;
  }

  /** Libellé lisible pour la colonne d’état (carte). */
  get etatColumnShortLabel(): string {
    if (!this.etatStatsColumn) {
      return '';
    }
    const s = this.etatStatsColumn.replace(/([A-Z])/g, ' $1').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  get detailModalTitle(): string {
    return 'Détails de l’enregistrement';
  }

  get detailShowWorkflowValidate(): boolean {
    const row = this.detailSourceRow;
    return row != null && this.hasWorkflow && this.canValidateWorkflow(row);
  }

  get detailShowWorkflowReject(): boolean {
    const row = this.detailSourceRow;
    return row != null && this.hasWorkflow && this.canRejectOrReturnWorkflow(row);
  }

  get detailShowWorkflowReturn(): boolean {
    return this.detailShowWorkflowReject;
  }

  get formModalTitle(): string {
    if (!this.hasCreateForm) {
      return this.formMode === 'edit' ? 'Modifier' : 'Ajout';
    }
    return this.formMode === 'edit'
      ? 'Modifier l’enregistrement'
      : 'Nouvel enregistrement';
  }

  /** Colonne Actions : au minimum le bouton Détails. */
  get showActionsColumn(): boolean {
    return !!this.apiPath;
  }

  get canUseRowActions(): boolean {
    return this.showActionsColumn && (this.canUpdateRecord || this.canDeleteRecord || this.hasWorkflow);
  }

  get canCreateRecord(): boolean {
    return this.hasPermission('CREER');
  }

  get canUpdateRecord(): boolean {
    return this.hasPermission('MODIFIER');
  }

  get canDeleteRecord(): boolean {
    return this.hasPermission('MODIFIER');
  }

  get hasWorkflow(): boolean {
    return !!this.workflowFeature;
  }

  workflowStatusLabel(row: Record<string, unknown>): string {
    return sharedWorkflowStatusLabel(row, {
      username: this.auth.currentSession?.username,
      validatorView: actsAsWorkflowValidator(this.auth.currentSession),
    });
  }

  workflowStatusClass(row: Record<string, unknown>): string {
    return `badge ${workflowStatusBadgeClass(row, {
      username: this.auth.currentSession?.username,
      validatorView: actsAsWorkflowValidator(this.auth.currentSession),
    })}`;
  }

  workflowTooltip(row: Record<string, unknown>): string {
    const motif = String(row['workflowMotifRejet'] ?? '').trim();
    if (motif) {
      return `Motif rejet : ${motif}`;
    }
    const commentaire = String(row['workflowCommentaireRetour'] ?? '').trim();
    if (commentaire) {
      return `Commentaire retour : ${commentaire}`;
    }
    return this.workflowStatusLabel(row);
  }

  canSubmitWorkflow(row: Record<string, unknown>): boolean {
    if (!this.hasWorkflow || !this.canUpdateRecord || this.workflowSubmittingId !== null) {
      return false;
    }
    if (!canShowWorkflowMutatingActions(row)) {
      return false;
    }
    const id = this.resolveRowId(row);
    if (id == null) {
      return false;
    }
    const status = this.workflowStatus(row);
    return status === null || status === 'BROUILLON' || status === 'RETOURNE';
  }

  canValidateWorkflow(row: Record<string, unknown>): boolean {
    return (
      canShowWorkflowMutatingActions(row) &&
      this.nextWorkflowStatus(row) !== null &&
      this.workflowSubmittingId === null
    );
  }

  canRejectOrReturnWorkflow(row: Record<string, unknown>): boolean {
    return (
      canShowWorkflowMutatingActions(row) &&
      this.nextWorkflowStatus(row) !== null &&
      this.workflowSubmittingId === null
    );
  }

  submitWorkflowRow(row: Record<string, unknown>): void {
    this.runWorkflowAction(row, 'soumettre', {});
  }

  validateWorkflowRow(row: Record<string, unknown>): void {
    this.runWorkflowAction(row, 'valider', {});
  }

  openWorkflowDecision(row: Record<string, unknown>, action: WorkflowDecisionAction): void {
    const id = this.resolveRowId(row);
    if (id == null || !this.canRejectOrReturnWorkflow(row)) {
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
    const payload =
      this.workflowDecisionAction === 'rejeter'
        ? { motif: text }
        : { commentaire: text || null };
    this.runWorkflowAction(this.workflowDecisionTarget, this.workflowDecisionAction, payload);
  }

  private runWorkflowAction(
    row: Record<string, unknown>,
    action: 'soumettre' | 'valider' | WorkflowDecisionAction,
    payload: Record<string, unknown>,
  ): void {
    const id = this.resolveRowId(row);
    if (!this.apiPath || id == null || this.workflowSubmittingId !== null) {
      return;
    }
    this.workflowSubmittingId = id;
    this.errorMessage = null;
    this.workflowDecisionError = null;
    const params: Record<string, string> = {
      resource: this.apiPath,
      recordId: String(id),
    };
    const feature = this.workflowFeature ?? this.permissionFeature;
    if (feature) {
      params['feature'] = feature;
    }
    const url = `${this.apiBaseUrl}/api/saisie-workflows/${action}`;
    this.http.put<unknown>(url, payload, { params }).subscribe({
      next: () => {
        this.workflowSubmittingId = null;
        this.closeWorkflowDecision();
        this.successMessage = this.workflowSuccessMessage(action);
        this.fetch();
      },
      error: (err: HttpErrorResponse) => {
        this.workflowSubmittingId = null;
        const msg = formatHttpError(err, 'Action de workflow refusée.');
        if (this.workflowDecisionOpen) {
          this.workflowDecisionError = msg;
        } else {
          this.errorMessage = msg;
        }
      },
    });
  }

  columnHeaderLabel(columnKey: string): string {
    return resolveColumnHeaderLabel(columnKey, this.columnLabels);
  }

  formatCell(value: unknown, columnKey?: string): string {
    if (value === null || value === undefined) {
      return '—';
    }
    const refLabel = this.tryFormatApiRef(value);
    if (refLabel != null) {
      return refLabel;
    }
    if (typeof value === 'boolean') {
      return value ? 'Oui' : 'Non';
    }
    if (typeof value === 'number' && this.columnLooksLikeBooleanFlag(columnKey)) {
      if (value === 1) {
        return 'Oui';
      }
      if (value === 0) {
        return 'Non';
      }
    }
    if (typeof value === 'string' && this.columnLooksLikeBooleanFlag(columnKey)) {
      const s = value.trim().toLowerCase();
      if (['true', '1', 'oui', 'yes'].includes(s)) {
        return 'Oui';
      }
      if (['false', '0', 'non', 'no'].includes(s)) {
        return 'Non';
      }
    }
    if (typeof value === 'string' && this.looksLikeIsoDate(value)) {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short' }).format(d);
      }
    }
    if (typeof value === 'object') {
      const s = JSON.stringify(value);
      return s.length > 120 ? `${s.slice(0, 117)}…` : s;
    }
    return String(value);
  }

  /**
   * Objet référence API typique `{ id, code?, libelle? }` (format B) → libellé tableau / recherche.
   */
  private tryFormatApiRef(value: unknown): string | null {
    if (value == null || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    const o = value as Record<string, unknown>;
    if (!('id' in o)) {
      return null;
    }
    const parts: string[] = [];
    const code = o['code'];
    const libelle = o['libelle'];
    if (typeof code === 'string' && code.trim()) {
      parts.push(code.trim());
    }
    if (typeof libelle === 'string' && libelle.trim()) {
      parts.push(libelle.trim());
    }
    if (parts.length) {
      return parts.join(' — ');
    }
    return '—';
  }

  getFieldOptions(field: ReferentielFormField): Array<{ value: string | number; label: string }> {
    const options = field.options?.length
      ? field.options
      : (this.fieldOptions[this.optionsCacheKey(field)] ?? []);
    return sortByLabel(options, (opt) => opt.label);
  }

  clearListFilter(): void {
    this.listFilter = '';
    this.resetListPage();
  }

  clearAllListFilters(): void {
    this.clearListFilter();
    this.clearWorkflowQueueFilters();
  }

  formatSyncTime(): string {
    if (!this.lastSyncedAt) {
      return '—';
    }
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(this.lastSyncedAt);
  }

  refresh(): void {
    this.successMessage = null;
    this.clearAllListFilters();
    this.fetch();
  }

  bool(value: unknown): boolean {
    return value === true || value === 1 || value === '1' || value === 'true';
  }

  isWorkflowEditable(row: Record<string, unknown>): boolean {
    if (!this.hasWorkflow) {
      return true;
    }
    if (!canShowWorkflowMutatingActions(row)) {
      return false;
    }
    return isSubordinateWorkflowEditable(row);
  }

  /** Libellé / info-bulle du bouton supprimer (explique le verrou workflow). */
  deleteActionTitle(row: Record<string, unknown>): string {
    if (this.isWorkflowEditable(row)) {
      return 'Supprimer';
    }
    return 'Suppression impossible : fiche soumise ou déjà validée (brouillon ou retourné uniquement)';
  }

  resetListPage(): void {
    this.listPageIndex = 0;
  }

  onListPageSizeChange(): void {
    this.resetListPage();
  }

  goPrevListPage(): void {
    if (!this.canGoPrevListPage) {
      return;
    }
    this.listPageIndex = this.currentListPageIndex - 1;
  }

  goNextListPage(): void {
    if (!this.canGoNextListPage) {
      return;
    }
    this.listPageIndex = this.currentListPageIndex + 1;
  }

  resolveRowId(row: Record<string, unknown>): string | number | null {
    const v = row['id'];
    if (typeof v === 'number' && !Number.isNaN(v)) {
      return v;
    }
    if (typeof v === 'string' && v.trim() !== '') {
      return v;
    }
    return null;
  }

  openCreateModal(): void {
    if (!this.canCreateRecord) {
      this.errorMessage = 'Vous n’avez pas la permission de créer cet enregistrement.';
      return;
    }
    this.formError = null;
    this.formMode = 'create';
    this.effectifValidationRevealed = false;
    this.editingId = null;
    this.optionSeeds = {};
    this.syncInputsFromParent();
    if (!this.hasCreateForm) {
      this.recordForm = null;
      this.formModalOpen = true;
      return;
    }
    // Construire le formulaire avant le chargement d’options, puis ré-appliquer les auto-sélections
    // (évite la course : options déjà en cache appliquées alors que recordForm est encore null).
    this.refreshEffectifFormLayout();
    this.recordForm = this.buildRecordForm();
    this.loadFieldOptions();
    this.ensureAutoSelectedFields();
    this.formModalOpen = true;
  }

  openDetails(row: Record<string, unknown>): void {
    const id = this.resolveRowId(row);
    if (id == null || !this.apiPath) {
      return;
    }
    this.detailModalOpen = true;
    this.detailLoading = true;
    this.detailFields = [];
    this.detailSubtitle = this.buildDeleteLabel(row);
    this.detailRecordId = id;
    this.detailSourceRow = row;
    const url = `${this.apiBaseUrl}${this.apiPath}/${encodeURIComponent(String(id))}`;
    this.http.get<Record<string, unknown>>(url).subscribe({
      next: (full) => {
        this.detailFields = this.buildDetailFields(full);
        this.detailLoading = false;
      },
      error: () => {
        this.detailFields = this.buildDetailFields(row);
        this.detailLoading = false;
      },
    });
  }

  closeDetails(): void {
    this.detailModalOpen = false;
    this.detailLoading = false;
    this.detailFields = [];
    this.detailSubtitle = '';
    this.detailRecordId = null;
    this.detailSourceRow = null;
  }

  openHistoryFromDetail(): void {
    if (this.detailRecordId == null || !this.hasWorkflow) {
      return;
    }
    this.historyOpen = true;
  }

  closeHistory(): void {
    this.historyOpen = false;
  }

  private buildDetailFields(row: Record<string, unknown>): MenaRecordDetailField[] {
    if (this.inputEffectifDenseForm && this.fieldsForForm.length > 0) {
      return this.buildEffectifDetailFields(row);
    }
    const seen = new Set<string>();
    const fields: MenaRecordDetailField[] = [];
    const push = (key: string, label?: string) => {
      if (seen.has(key) || key.startsWith('_') || key === 'hibernateLazyInitializer') {
        return;
      }
      if (this.shouldSkipDetailKey(key, row)) {
        return;
      }
      seen.add(key);
      const finalLabel = label ?? this.columnHeaderLabel(key);
      const value = this.formatCell(row[key], key);
      // Même libellé déjà affiché (ex. idPeriodeActivite puis periodeActivite) : garder une seule ligne,
      // en préférant la valeur renseignée.
      const existing = fields.find((x) => x.label.toLowerCase() === finalLabel.toLowerCase());
      if (existing) {
        if ((!existing.value || existing.value === '—') && value && value !== '—') {
          existing.value = value;
        }
        return;
      }
      fields.push({ label: finalLabel, value });
    };
    for (const f of this.fieldsForForm) {
      push(f.key, f.label);
    }
    const keys = Object.keys(row).sort((a, b) => a.localeCompare(b, 'fr'));
    for (const k of keys) {
      push(k);
    }
    fields.push(...this.validationDetailFields(row));
    return fields;
  }

  /**
   * Champs techniques du circuit de validation (workflowStatut, workflowEditable…) : jamais affichés tels
   * quels (retour de tests : « enlever le mot workflow »). Remplacés par la section « Circuit de validation ».
   */
  private isTechnicalDetailKey(key: string): boolean {
    return (
      /^workflow/i.test(key) ||
      /^valide(Coord|Sup|Central)Nom$/.test(key) ||
      // Anciens indicateurs de validation : remplacés par le circuit de validation, ils pouvaient le contredire
      // (ex. « En attente coordonnateur » sur un brouillon).
      /^validee(Coordonnateur|Superviseur|Centrale|Iepp)$/.test(key) ||
      key === 'niveauValidation' ||
      key === 'statutValidation' ||
      // Identifiants internes, sans intérêt pour l'utilisateur.
      key === 'id' ||
      key === 'idIep' ||
      key === 'idDrena' ||
      key === 'resourcePath' ||
      key === 'recordId'
    );
  }

  private validationDetailFields(row: Record<string, unknown>): MenaRecordDetailField[] {
    const text = (k: string) => {
      const v = row[k];
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    const items: Array<[string, string | null]> = [
      ['Statut', text('workflowStatutLibelle') ?? text('workflowOngletLibelle')],
      ['Saisi par', text('workflowProprietaire')],
      ['Soumis par', text('workflowSoumisPar')],
      ['Motif du rejet', text('workflowMotifRejet')],
      ['Commentaire du retour', text('workflowCommentaireRetour')],
    ];
    const present = items.filter(([, v]) => v != null);
    if (!present.length) {
      return [];
    }
    return [
      { label: 'Circuit de validation', value: '', section: true },
      ...present.map(([label, value]) => ({ label, value: value as string })),
    ];
  }

  /**
   * Détail Apprenant : infos générales → totaux → tranches d’âge regroupées.
   */
  private buildEffectifDetailFields(row: Record<string, unknown>): MenaRecordDetailField[] {
    const fields: MenaRecordDetailField[] = [];
    const seen = new Set<string>();

    const pushField = (formField: ReferentielFormField) => {
      const { key, value } = this.resolveDetailValue(row, formField);
      if (seen.has(key) || seen.has(formField.key)) {
        return;
      }
      seen.add(key);
      seen.add(formField.key);
      fields.push({
        label: formField.label,
        value,
      });
    };

    const pushSection = (title: string) => {
      fields.push({ label: title, value: '', section: true });
    };

    const general = this.fieldsForForm.filter((f) => f.type !== 'number' && !f.hidden);
    const totals = this.fieldsForForm.filter((f) => f.type === 'number' && !f.hidden && this.isEffectifTotalField(f));
    const parts = this.fieldsForForm.filter((f) => f.type === 'number' && !f.hidden && !this.isEffectifTotalField(f));
    const groups = groupEffectifNumericParts(parts);

    if (general.length) {
      pushSection('Informations générales');
      for (const f of general) {
        pushField(f);
      }
    }

    // Code auto / id utiles s’ils existent en ligne et pas déjà poussés
    for (const k of Object.keys(row)) {
      if (seen.has(k) || k.startsWith('_') || k === 'hibernateLazyInitializer') {
        continue;
      }
      if (this.shouldSkipDetailKey(k, row)) {
        continue;
      }
      if (/^code/i.test(k) || k === 'id') {
        seen.add(k);
        // Insérer le code juste après le titre générales si présent
        const insertAt = fields.findIndex((x) => x.section && x.label === 'Informations générales') + 1;
        const item = { label: this.columnHeaderLabel(k), value: this.formatCell(row[k], k) };
        if (insertAt > 0) {
          fields.splice(insertAt, 0, item);
        } else {
          fields.unshift(item);
        }
      }
    }

    if (totals.length) {
      pushSection('Effectif total');
      for (const f of totals) {
        pushField(f);
      }
    }

    if (groups.length) {
      pushSection('Effectifs');
      for (const g of groups) {
        pushSection(g.title);
        if (g.children?.length) {
          for (const child of g.children) {
            pushSection(child.title);
            for (const f of child.fields) {
              pushField(f);
            }
          }
        } else {
          for (const f of g.fields) {
            pushField(f);
          }
        }
      }
    }

    return fields;
  }

  /** Préfère la clé enrichie (ex. periodeActivite) quand l’id brut est redondant. */
  private resolveDetailValue(
    row: Record<string, unknown>,
    formField: ReferentielFormField,
  ): { key: string; value: string } {
    const key = formField.key;
    const aliases: Record<string, string[]> = {
      idPeriodeActivite: ['periodeActivite', 'PeriodeActivite'],
      idAnneeScolaire: ['anneeScolaire', 'AnneeScolaire'],
      idCentre: ['centre', 'Centre', 'alpha', 'Alpha'],
      idNiveauAlpha: ['niveauAlpha', 'NiveauAlpha'],
      idNiveauCp: ['niveauCp', 'NiveauCp'],
      idNiveauSie: ['niveauSie', 'NiveauSie'],
      idCampagne: ['campagne', 'Campagne'],
      cecIdCentre: ['cecIdCentre', 'ecoleRattachement'],
    };
    for (const alt of aliases[key] ?? []) {
      if (row[alt] !== undefined && row[alt] !== null) {
        return { key: alt, value: this.formatCell(row[alt], alt) };
      }
    }
    if (row[key] !== undefined) {
      return { key, value: this.formatCell(row[key], key) };
    }
    return { key, value: '—' };
  }

  /** Évite le doublon id brut + objet référentiel enrichi (ex. performance : idPeriodeActivite + periodeActivite). */
  private shouldSkipDetailKey(key: string, row: Record<string, unknown>): boolean {
    if (this.isTechnicalDetailKey(key)) {
      return true;
    }
    const refByIdKey: Record<string, string> = {
      idPeriodeActivite: 'periodeActivite',
      idAlpha: 'alpha',
      idNiveauAlpha: 'niveauAlpha',
      idNiveauControle: 'niveauControle',
      idNiveauEvaluation: 'niveauEvaluation',
      idThemeEvaluation: 'themeEvaluation',
      idTauxEvaluation: 'tauxEvaluation',
    };
    const refKey = refByIdKey[key];
    if (!refKey) {
      return false;
    }
    const ref = row[refKey];
    return ref != null && typeof ref === 'object';
  }

  openEditModal(row: Record<string, unknown>): void {
    if (!this.hasCreateForm || !this.canUpdateRecord || !this.isWorkflowEditable(row)) {
      return;
    }
    const id = this.resolveRowId(row);
    if (id == null) {
      return;
    }
    if (!confirmEditOfOtherAuthor(this.auth, row)) {
      return;
    }
    this.formError = null;
    this.formMode = 'edit';
    this.effectifValidationRevealed = false;
    this.editingId = id;
    this.captureOptionSeedsFromRow(row);
    this.refreshEffectifFormLayout();
    this.loadFieldOptions();
    this.recordForm = this.buildRecordForm(this.rowToFormValues(row));
    this.ensureCentreValueOptions();
    this.formModalOpen = true;
  }

  closeFormModal(): void {
    this.formModalOpen = false;
    this.recordForm = null;
    this.formError = null;
    this.formSubmitting = false;
    this.editingId = null;
    this.optionSeeds = {};
  }

  submitRecord(): void {
    if (!this.recordForm || !this.apiPath) {
      return;
    }
    this.ensureAutoSelectedFields();
    this.recordForm.markAllAsTouched();
    this.effectifValidationRevealed = true;
    if (this.recordForm.invalid) {
      const missing = this.fieldsForForm
        .filter((f) => this.recordForm?.get(f.key)?.invalid)
        .map((f) => f.label || f.key);
      this.formError =
        missing.length > 0
          ? `Formulaire incomplet : ${missing.join(', ')}.`
          : 'Formulaire incomplet : vérifiez les champs obligatoires.';
      this.scrollToFormError();
      return;
    }
    if (this.hasEffectifTotalControl && !this.effectifSumMatches) {
      this.formError =
        `La somme des effectifs saisis (${this.effectifPartsSum}) doit être égale à l’effectif total (${this.effectifTotalTarget}).`;
      this.scrollToFormError();
      return;
    }
    if (this.inputEffectifDenseForm && this.recordForm) {
      const subsetErrors = effectifSubsetViolations(
        this.recordForm.getRawValue() as Record<string, unknown>,
        this.fieldsForForm,
      );
      if (subsetErrors.length > 0) {
        this.formError = subsetErrors[0];
        this.scrollToFormError();
        return;
      }
    }
    const payload = this.buildPayload(this.recordForm.getRawValue());
    this.formSubmitting = true;
    this.formError = null;

    if (this.formMode === 'create') {
      const url = `${this.apiBaseUrl}${this.apiPath}`;
      this.http.post<Record<string, unknown>>(url, payload).subscribe({
        next: (created) => {
          const id = this.resolveRowId(created);
          const done = () => this.onFormSuccess('Enregistrement créé avec succès.');
          if (this.hasWorkflow && this.workflowFeature && this.auth.hasRole('CONSEILLER') && id != null) {
            const feat = this.workflowFeature ?? 'SAISIE_DONNEES';
            this.http
              .post(`${this.apiBaseUrl}/api/saisie-workflows/claim`, {}, {
                params: { resource: this.apiPath, recordId: String(id), feature: feat },
              })
              .subscribe({ next: () => done(), error: () => done() });
            return;
          }
          done();
        },
        error: (err: HttpErrorResponse) => this.onFormHttpError(err),
      });
      return;
    }

    if (this.editingId == null) {
      this.formSubmitting = false;
      return;
    }
    const url = `${this.apiBaseUrl}${this.apiPath}/${encodeURIComponent(String(this.editingId))}`;
    this.http.put<unknown>(url, payload).subscribe({
      next: () => this.onFormSuccess('Enregistrement mis à jour.'),
      error: (err: HttpErrorResponse) => this.onFormHttpError(err),
    });
  }

  private onFormSuccess(msg: string): void {
    this.formSubmitting = false;
    this.closeFormModal();
    this.successMessage = msg;
    this.fetch();
  }

  private onFormHttpError(err: HttpErrorResponse): void {
    this.formSubmitting = false;
    this.formError = formatHttpError(
      err,
      'Opération refusée (données invalides, contraintes serveur ou droits).',
    );
  }

  openDeleteModal(row: Record<string, unknown>): void {
    if (!this.canDeleteRecord || !this.isWorkflowEditable(row)) {
      return;
    }
    const id = this.resolveRowId(row);
    if (id == null) {
      return;
    }
    this.deleteError = null;
    this.deleteTargetId = id;
    this.deleteTargetLabel = this.buildDeleteLabel(row);
    this.deleteModalOpen = true;
  }

  cancelDelete(): void {
    this.deleteModalOpen = false;
    this.deleteTargetId = null;
    this.deleteTargetLabel = '';
    this.deleteSubmitting = false;
    this.deleteError = null;
  }

  confirmDelete(): void {
    if (this.deleteTargetId == null || !this.apiPath) {
      return;
    }
    this.deleteSubmitting = true;
    this.deleteError = null;
    const url = `${this.apiBaseUrl}${this.apiPath}/${encodeURIComponent(String(this.deleteTargetId))}`;
    this.http.delete(url).subscribe({
      next: () => {
        this.deleteSubmitting = false;
        this.cancelDelete();
        this.successMessage = 'Enregistrement supprimé.';
        this.fetch();
      },
      error: (err: HttpErrorResponse) => {
        this.deleteSubmitting = false;
        this.deleteError = formatHttpError(
          err,
          'Suppression impossible (contraintes métier, rattachements ou droits).',
        );
      },
    });
  }

  private buildDeleteLabel(row: Record<string, unknown>): string {
    const id = this.resolveRowId(row);
    for (const col of this.columns) {
      if (col === 'id') {
        continue;
      }
      const v = row[col];
      if (v !== null && v !== undefined) {
        const s = this.formatCell(v, col).trim();
        if (s && s !== '—') {
          return s.length > 80 ? `${s.slice(0, 77)}…` : s;
        }
      }
    }
    return 'Cet enregistrement';
  }

  private hasPermission(permission: string): boolean {
    if (!this.permissionFeature) {
      return true;
    }
    return this.auth.hasPermission(`${this.permissionFeature}:${permission}`);
  }

  private workflowStatus(row: Record<string, unknown>): WorkflowStatus | null {
    const raw = row['workflowStatut'];
    if (typeof raw !== 'string') {
      return null;
    }
    switch (raw) {
      case 'BROUILLON':
      case 'SOUMIS':
      case 'VALIDEE_COORDONNATEUR':
      case 'VALIDEE_SUPERVISEUR':
      case 'VALIDEE_CENTRALE':
      case 'REJETE':
      case 'RETOURNE':
        return raw;
      default: {
        const _exhaustive: never = raw as never;
        void _exhaustive;
        return null;
      }
    }
  }

  private workflowStatusText(status: WorkflowStatus): string {
    switch (status) {
      case 'BROUILLON':
        return 'Brouillon';
      case 'SOUMIS':
        return 'Soumis';
      case 'VALIDEE_COORDONNATEUR':
        return 'Validé coordonnateur';
      case 'VALIDEE_SUPERVISEUR':
        return 'Validé superviseur';
      case 'VALIDEE_CENTRALE':
        return 'Validé central';
      case 'REJETE':
        return 'Rejeté';
      case 'RETOURNE':
        return 'Retourné';
      default: {
        const _exhaustive: never = status;
        return _exhaustive;
      }
    }
  }

  private workflowSuccessMessage(action: 'soumettre' | 'valider' | WorkflowDecisionAction): string {
    switch (action) {
      case 'soumettre':
        return 'Donnée soumise pour validation.';
      case 'valider':
        return 'Validation effectuée.';
      case 'rejeter':
        return 'Donnée rejetée.';
      case 'retourner':
        return 'Donnée retournée pour correction.';
      default: {
        const _exhaustive: never = action;
        return _exhaustive;
      }
    }
  }

  private nextWorkflowStatus(row: Record<string, unknown>): WorkflowStatus | null {
    const feature = this.workflowFeature ?? this.permissionFeature;
    if (feature && !this.auth.hasPermission(`${feature}:VALIDER`)) {
      return null;
    }
    const status = this.workflowStatus(row);
    if (status === 'SOUMIS' && this.hasValidatorRole(['COORDONNATEUR'])) {
      return 'VALIDEE_COORDONNATEUR';
    }
    if (
      status === 'VALIDEE_COORDONNATEUR' &&
      this.hasValidatorRole(['SUPERVISEUR'])
    ) {
      return 'VALIDEE_SUPERVISEUR';
    }
    if (
      status === 'VALIDEE_SUPERVISEUR' &&
      this.hasValidatorRole(['SUPERVISEUR_AENF', 'DIRECTEUR'])
    ) {
      return 'VALIDEE_CENTRALE';
    }
    return null;
  }

  private hasValidatorRole(roles: string[]): boolean {
    return this.auth.hasAnyRole([...roles, 'ADMIN', 'SUPER_ADMIN', 'SUPER_ROOT']);
  }

  private sumFormNumberFields(fields: ReferentielFormField[]): number {
    if (!this.recordForm) {
      return 0;
    }
    let sum = 0;
    for (const f of fields) {
      const raw = this.recordForm.get(f.key)?.value;
      if (raw === '' || raw === null || raw === undefined) {
        continue;
      }
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(n)) {
        sum += n;
      }
    }
    return sum;
  }

  /** Figé à l’ouverture / changement de schéma — ne pas recalculer à chaque cycle CD. */
  private refreshEffectifFormLayout(): void {
    const key = `${this.inputEffectifDenseForm ? '1' : '0'}|${this.fieldsForForm.map((f) => f.key).join('|')}`;
    if (key === this.effectifFormLayoutKey) {
      return;
    }
    this.effectifFormLayoutKey = key;
    this.cachedFormFieldsNonNumeric = this.fieldsForForm.filter((f) => f.type !== 'number' && !f.hidden);
    this.cachedFormFieldsNumericTotals = this.fieldsForForm
      .filter((f) => f.type === 'number' && !f.hidden && this.isEffectifTotalField(f))
      .sort((a, b) => this.effectifGenderSortKey(a.key) - this.effectifGenderSortKey(b.key));
    this.cachedFormFieldsNumericGroups = this.inputEffectifDenseForm
      ? groupEffectifNumericParts(
          this.fieldsForForm.filter((f) => f.type === 'number' && !f.hidden && !this.isEffectifTotalField(f)),
        )
      : [];
  }

  private effectifGenderSortKey(key: string): number {
    const gender = effectifFieldGender(key);
    if (gender === 'H') {
      return 0;
    }
    if (gender === 'F') {
      return 1;
    }
    return 2;
  }

  /**
   * Champ « Effectif total » (ou totaux H/F) vs rubriques détaillées.
   */
  private isEffectifTotalField(field: ReferentielFormField): boolean {
    if (field.type !== 'number') {
      return false;
    }
    if (field.effectifRole === 'legacyTotal' || field.effectifRole === 'part') {
      return false;
    }
    if (field.effectifRole === 'total') {
      return true;
    }
    const label = (field.label ?? '').toLowerCase();
    if (label.includes('effectif total') || /effectif\s+niveau/.test(label)) {
      return true;
    }
    // Clés métier : …NiveauH|F / …NiveauHomme|Femme (pas le total unique legacy NiveauCp|Cec|Sie)
    return /(NiveauHomme|NiveauFemme|NiveauH|NiveauF|alphaNiveauFemme)$/i.test(field.key);
  }

  private buildRecordForm(
    initial?: Record<string, unknown> | null,
  ): FormGroup {
    const controls: Record<string, unknown> = {};
    for (const f of this.fieldsForForm) {
      const validators = [];
      if (f.required) {
        validators.push(Validators.required);
      }
      if (f.maxLength != null && f.maxLength > 0) {
        validators.push(Validators.maxLength(f.maxLength));
      }
      let val: unknown;
      if (initial && f.key in initial) {
        val = initial[f.key];
      } else {
        val = f.type === 'checkbox' ? false : f.type === 'number' ? '' : f.type === 'select' ? null : '';
      }
      if (validators.length > 0) {
        controls[f.key] = [val, validators];
      } else {
        controls[f.key] = [val];
      }
    }
    return this.fb.group(controls);
  }

  /**
   * Valeur brute pour préremplir le formulaire : clé formulaire ou alias JSON enrichi (effectif, etc.).
   */
  private rowValueForFormField(row: Record<string, unknown>, fieldKey: string): unknown {
    const direct = row[fieldKey];
    if (direct !== undefined && direct !== null) {
      return direct;
    }
    const fallbacks: Record<string, string[]> = {
      idCentre: ['Alpha', 'Centre', 'alpha', 'centre'],
      // Performance, contrôle… : l'API renvoie l'objet « alpha » ; sans ce lien, le centre restait vide en modification.
      idAlpha: ['Alpha', 'alpha'],
      idPeriodeActivite: ['PeriodeActivite', 'periodeActivite'],
      idNiveauAlpha: ['NiveauAlpha', 'niveauAlpha'],
      idNiveauCp: ['NiveauCp', 'niveauCp'],
      idNiveauSie: ['NiveauSie', 'niveauSie'],
      idAnneeScolaire: ['AnneeScolaire', 'anneeScolaire'],
      idDifficulte: ['Difficulte', 'difficulte'],
      idImpact: ['Impact', 'impact'],
      idInfrastructure: ['Infrastructure', 'infrastructure'],
      idCompetence: ['Competence', 'competence'],
      idDesignation: ['Designation', 'designation'],
      idMaterielPedagogique: ['MaterielPedagogique', 'materielPedagogique'],
      idNatureDocument: ['NatureDocument', 'natureDocument'],
      idTypeDocument: ['TypeDocument', 'typeDocument'],
      idPartenaire: ['Partenaire', 'partenaire'],
      idCategorieAppui: ['CategorieAppui', 'categorieAppui'],
      idRegion: ['Region', 'region'],
      idDrena: ['Drena', 'drena'],
      idDepartement: ['Departement', 'departement'],
      idSousPrefecture: ['SousPrefecture', 'sousPrefecture'],
      idMilieuImplentation: ['MilieuImplantation', 'milieuImplantation'],
      idCommune: ['Commune', 'commune'],
      codeRegion: ['code'],
      libelleRegion: ['libelle'],
      codeDrena: ['code'],
      nomDrena: ['libelle'],
      codeDepartement: ['code'],
      nomDepartement: ['libelle'],
      codeCommune: ['code'],
      nomCommune: ['libelle'],
    };
    for (const alt of fallbacks[fieldKey] ?? []) {
      const v = row[alt];
      if (v !== undefined && v !== null) {
        return v;
      }
    }
    return direct;
  }

  private rowToFormValues(row: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of this.fieldsForForm) {
      let v = this.rowValueForFormField(row, f.key);
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        const o = v as Record<string, unknown>;
        if ('id' in o && (typeof o['id'] === 'number' || typeof o['id'] === 'string')) {
          v = o['id'];
        }
      }
      if (f.type === 'checkbox') {
        out[f.key] = !!v;
      } else if (f.type === 'number') {
        if (v === null || v === undefined || v === '') {
          out[f.key] = '';
        } else {
          const n = typeof v === 'number' ? v : Number(v);
          out[f.key] = Number.isNaN(n) ? '' : n;
        }
      } else if (f.type === 'select') {
        if (v === null || v === undefined || v === '') {
          out[f.key] = null;
        } else {
          const n = typeof v === 'number' ? v : Number(v);
          out[f.key] = Number.isNaN(n) ? v : n;
        }
      } else if (f.type === 'date' && typeof v === 'string' && v.length >= 10) {
        out[f.key] = v.slice(0, 10);
      } else {
        out[f.key] = v ?? '';
      }
    }
    return out;
  }

  private buildPayload(raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of this.fieldsForForm) {
      const v = raw[f.key];
      if (f.type === 'checkbox') {
        out[f.key] = !!v;
        continue;
      }
      if (v === '' || v === null || v === undefined) {
        if (f.required) {
          out[f.key] = v;
        }
        continue;
      }
      if (f.type === 'number' || f.type === 'select') {
        if (v === '' || v === null || v === undefined) {
          if (f.required) {
            out[f.key] = null;
          }
          continue;
        }
        const n = typeof v === 'number' ? v : Number(v);
        if (!Number.isNaN(n)) {
          out[f.key] = f.type === 'select' && f.payloadAsObjectId ? { id: n } : n;
        } else if (f.type === 'select') {
          out[f.key] = f.payloadAsObjectId ? { id: v } : v;
        }
      } else {
        out[f.key] = v;
      }
    }
    this.syncLegacyEffectifTotals(out);
    return out;
  }

  /** Remplit le total unique historique (NiveauCp|Cec|Sie) = total H + total F. */
  private syncLegacyEffectifTotals(out: Record<string, unknown>): void {
    const legacyFields = this.fieldsForForm.filter((f) => f.effectifRole === 'legacyTotal');
    if (!legacyFields.length) {
      return;
    }
    const combined =
      this.sumFormNumberFields(this.formFieldsNumericTotalsH) +
      this.sumFormNumberFields(this.formFieldsNumericTotalsF);
    for (const leg of legacyFields) {
      out[leg.key] = combined;
    }
  }

  private rowMatchesFilter(row: Record<string, unknown>, q: string): boolean {
    const id = this.resolveRowId(row);
    if (id != null && String(id).toLowerCase().includes(q)) {
      return true;
    }
    const keys = this.filterableKeys.length ? this.filterableKeys : this.columns;
    for (const col of keys) {
      if (this.formatCell(row[col], col).toLowerCase().includes(q)) {
        return true;
      }
    }
    return false;
  }

  private isTruthyEtat(v: unknown): boolean {
    if (typeof v === 'boolean') {
      return v;
    }
    if (typeof v === 'number') {
      return v !== 0;
    }
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'oui' || s === 'yes';
    }
    return false;
  }

  private isFalsyEtat(v: unknown): boolean {
    if (v === null || v === undefined) {
      return false;
    }
    if (typeof v === 'boolean') {
      return !v;
    }
    if (typeof v === 'number') {
      return v === 0;
    }
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      return s === 'false' || s === '0' || s === 'non' || s === 'no';
    }
    return false;
  }

  /**
   * Détecte une colonne booléenne « état / actif » (ex. etatAnneeScolaire) pour afficher la carte répartition.
   */
  private detectEtatColumn(): void {
    this.etatStatsColumn = null;
    if (!this.rows.length || !this.columns.length) {
      return;
    }

    const keyMatches = (k: string) =>
      /etat/i.test(k) ||
      /^(actif|active|enabled)$/i.test(k) ||
      /actif$/i.test(k);

    const columnLooksBoolean = (key: string): boolean => {
      let defined = 0;
      for (const row of this.rows) {
        const v = row[key];
        if (v === null || v === undefined) {
          continue;
        }
        defined++;
        const t = typeof v;
        if (t !== 'boolean' && t !== 'number' && t !== 'string') {
          return false;
        }
        if (t === 'number' && v !== 0 && v !== 1) {
          return false;
        }
        if (t === 'string') {
          const s = String(v).trim().toLowerCase();
          if (
            !['true', 'false', '0', '1', 'oui', 'non', 'yes', 'no', ''].includes(
              s,
            )
          ) {
            return false;
          }
        }
      }
      return defined > 0;
    };

    for (const key of this.columns) {
      if (!keyMatches(key) || !columnLooksBoolean(key)) {
        continue;
      }
      this.etatStatsColumn = key;
      return;
    }
  }

  private fetch(): void {
    this.loadSub?.unsubscribe();
    if (!this.apiPath) {
      this.errorMessage = 'Configuration de route incomplète (apiPath).';
      return;
    }
    this.loading = true;
    this.errorMessage = null;
    const url = `${this.apiBaseUrl}${this.apiPath}`;
    this.loadSub = this.http.get<unknown>(url).subscribe({
      next: (body) => {
        const list = unwrapListBody(body);
        this.rows = list as Record<string, unknown>[];
        this.buildColumns();
        this.detectEtatColumn();
        this.lastSyncedAt = new Date();
        this.loading = false;
        this.loadWorkflowStatuses();
      },
      error: (err: HttpErrorResponse) => {
        this.errorMessage = formatHttpError(
          err,
          'Impossible de charger les données (réseau, CORS, session ou erreur serveur).',
        );
        this.loading = false;
        this.rows = [];
        this.columns = [];
        this.filterableKeys = [];
        this.etatStatsColumn = null;
      },
    });
  }

  private buildColumns(): void {
    if (!this.rows.length) {
      this.columns = [];
      this.filterableKeys = [];
      return;
    }
    const first = this.rows[0];
    const keys = Object.keys(first).filter(
      (k) => !k.startsWith('_') && k !== 'hibernateLazyInitializer',
    );
    const hiddenIds = new Set<string>();
    /** Clé primaire : jamais affichée en liste (évite la colonne « Réf. » / id brut). */
    hiddenIds.add('id');
    for (const k of keys) {
      const nestedFk = k.match(/^id([A-Z][\w]*)$/);
      if (nestedFk) {
        const rest = nestedFk[1];
        const nestedKey = rest.charAt(0).toLowerCase() + rest.slice(1);
        const nested = first[nestedKey];
        if (nested != null && typeof nested === 'object' && !Array.isArray(nested)) {
          hiddenIds.add(k);
        }
      }
      if (!k.startsWith('id') || k.length <= 2) continue;
      const suffix = k.slice(2);
      const labelCandidates = [`nom${suffix}`, `libelle${suffix}`, `label${suffix}`];
      if (labelCandidates.some((c) => c in first)) hiddenIds.add(k);
    }
    const visibleKeys = keys.filter((k) => !hiddenIds.has(k));
    const workflowKeys = new Set([
      'workflowStatut',
      'workflowStatutLibelle',
      'workflowEditable',
      'workflowMotifRejet',
      'workflowCommentaireRetour',
      'workflowSoumisPar',
      'workflowProprietaire',
      'workflowDecidePar',
      'workflowValideCoordPar',
      'workflowValideSupPar',
      'workflowValideCentralPar',
      'workflowDateSoumission',
      'workflowDateDecision',
      'resourcePath',
      'recordId',
    ]);
    const businessVisibleKeys = filterVisibleListColumns(
      visibleKeys.filter((k) => !workflowKeys.has(k)),
    );
    businessVisibleKeys.sort();
    this.filterableKeys = businessVisibleKeys;

    const preferred = this.inputListColumnKeys ?? this.routeListColumnKeys;
    if (preferred != null && preferred.length > 0) {
      this.columns = this.pinAuteurColumns(
        filterVisibleListColumns(
          preferred.filter((k) => k in first && !hiddenIds.has(k) && !workflowKeys.has(k)),
        ),
        first,
      );
      return;
    }
    this.columns = this.pinAuteurColumns(businessVisibleKeys.slice(0, 18), first);
  }

  private pinAuteurColumns(keys: string[], first: Record<string, unknown>): string[] {
    const withoutAuteur = keys.filter(
      (k) =>
        k !== 'conseillerNom'
        && k !== 'coordonnateurNom'
        && k !== 'valideCoordNom'
        && k !== 'valideSupNom'
        && k !== 'valideCentralNom',
    );
    const roles = this.auth.currentSession?.roles;
    const pinned: string[] = [];
    if (canSeeConseillerAuteur(roles) && ('conseillerNom' in first || 'enregistrePar' in first)) {
      pinned.push('conseillerNom');
    }
    if (canSeeCoordonnateurAuteur(roles)) {
      if ('valideCoordNom' in first || 'workflowValideCoordPar' in first) {
        pinned.push('valideCoordNom');
      } else if ('coordonnateurNom' in first || 'idIep' in first) {
        pinned.push('coordonnateurNom');
      }
    }
    if (
      canSeeSuperviseurValidateur(roles)
      && ('valideSupNom' in first || 'workflowValideSupPar' in first)
    ) {
      pinned.push('valideSupNom');
    }
    if (
      canSeeCentralValidateur(roles)
      && ('valideCentralNom' in first || 'workflowValideCentralPar' in first)
    ) {
      pinned.push('valideCentralNom');
    }
    return [...pinned, ...withoutAuteur];
  }

  private loadWorkflowStatuses(): void {
    if (!this.hasWorkflow || !this.apiPath || !this.rows.length) {
      return;
    }
    if (this.rows.every((row) => typeof row['workflowStatut'] === 'string')) {
      this.applyCommissionSaisieListFilter();
      this.maybeOpenWorkflowDeepLink();
      return;
    }
    const ids = this.rows
      .map((row) => this.resolveRowId(row))
      .filter((id): id is string | number => id != null)
      .map((id) => String(id));
    if (!ids.length) {
      this.maybeOpenWorkflowDeepLink();
      return;
    }
    this.http.get<Record<string, Record<string, unknown>>>(
      `${this.apiBaseUrl}/api/saisie-workflows/statuses`,
      {
        params: {
          resource: this.apiPath,
          ids: ids.join(','),
        },
      },
    ).subscribe({
      next: (statuses) => {
        this.rows = this.rows.map((row) => {
          const id = this.resolveRowId(row);
          const status = id == null ? null : statuses[String(id)];
          return status ? { ...row, ...status } : row;
        });
        this.applyCommissionSaisieListFilter();
        this.buildColumns();
        this.maybeOpenWorkflowDeepLink();
      },
      error: () => {
        this.maybeOpenWorkflowDeepLink();
      },
    });
  }

  private maybeOpenWorkflowDeepLink(): void {
    if (!this.workflowDeepLinkPending) {
      return;
    }
    const recordId = readWorkflowDeepLinkRecordId(this.route);
    if (recordId == null) {
      return;
    }
    this.workflowDeepLinkPending = false;
    this.workflowQueueTab = readWorkflowDeepLinkTab(this.route);
    const resourceHint = this.route.snapshot.queryParamMap.get(WORKFLOW_DEEP_LINK_RESOURCE_PARAM)?.trim();
    if (resourceHint && this.apiPath && resourceHint !== this.apiPath.trim()) {
      clearWorkflowDeepLinkQueryParams(this.route, this.router);
      return;
    }
    const row = this.rows.find((candidate) => Number(this.resolveRowId(candidate)) === recordId);
    if (!row) {
      clearWorkflowDeepLinkQueryParams(this.route, this.router);
      return;
    }
    const tab = this.workflowQueueTab;
    if (tab === 'ACTION' && this.canValidateWorkflow(row)) {
      this.openDetails(row);
    } else if (tab === 'RENVOYE' && this.hasCreateForm && this.canUpdateRecord && this.isWorkflowEditable(row)) {
      this.openEditModal(row);
    } else if (this.hasCreateForm && this.canUpdateRecord && this.isWorkflowEditable(row)) {
      this.openEditModal(row);
    } else if (this.canValidateWorkflow(row)) {
      this.openDetails(row);
    } else {
      this.openDetails(row);
    }
    clearWorkflowDeepLinkQueryParams(this.route, this.router);
  }

  /**
   * Conseiller : lignes dont il est propriétaire / soumissionnaire (ou brouillon sans propriétaire en base).
   * Coordinateur et rôles de validation : hors brouillon, filtré par IEP lorsque l’utilisateur et la ligne ont un idIep.
   */
  private applyCommissionSaisieListFilter(): void {
    if (!this.hasWorkflow || !this.workflowFeature) {
      return;
    }
    const s = this.auth.currentSession;
    if (!s) {
      return;
    }
    if (this.auth.hasAnyRole(['ADMIN', 'SUPER_ADMIN', 'SUPER_ROOT'])) {
      return;
    }
    this.rows = this.rows.filter((row) => this.rowVisibleForCommissionSession(row));
  }

  private rowVisibleForCommissionSession(row: Record<string, unknown>): boolean {
    const s = this.auth.currentSession;
    if (!s) {
      return true;
    }
    const st = (row['workflowStatut'] as string | undefined) ?? 'BROUILLON';
    const prop = row['workflowProprietaire'] as string | null | undefined;
    const soum = row['workflowSoumisPar'] as string | null | undefined;
    const rowIep = this.resolveRowIepId(row);
    if (this.auth.hasRole('CONSEILLER')) {
      if (prop === s.username || soum === s.username) {
        return true;
      }
      return st === 'BROUILLON' && prop == null && soum == null;
    }
    if (
      this.auth.hasAnyRole([
        'COORDONNATEUR',
        'SUPERVISEUR',
        'SUPERVISEUR_AENF',
        'DIRECTEUR',
        'IEPP',
      ])
    ) {
      if (st === 'BROUILLON') {
        return false;
      }
      if (s.idIep != null && rowIep != null && rowIep !== s.idIep) {
        return false;
      }
      return true;
    }
    return true;
  }

  private resolveRowIepId(row: Record<string, unknown>): number | null {
    const v = row['idIep'];
    if (typeof v === 'number' && Number.isFinite(v)) {
      return v;
    }
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  private columnLooksLikeBooleanFlag(columnKey: string | undefined): boolean {
    if (!columnKey) {
      return false;
    }
    return (
      /etat/i.test(columnKey) ||
      /^(actif|active|enabled)$/i.test(columnKey) ||
      /actif$/i.test(columnKey)
    );
  }

  private looksLikeIsoDate(s: string): boolean {
    return /^\d{4}-\d{2}-\d{2}/.test(s.trim());
  }

  private loadFieldOptions(): void {
    for (const field of this.fieldsForForm) {
      if (field.type !== 'select' || field.options?.length || !field.optionsApiPath) continue;
      const cacheKey = this.optionsCacheKey(field);
      if (this.fieldOptionsApiLoaded.has(cacheKey)) {
        this.mergeSeedIntoFieldOptions(cacheKey);
        this.applyCachedAutoSelect(field);
        continue;
      }
      const optPath = field.optionsApiPath ?? '';
      const pathRoot = optPath.split('?')[0] ?? optPath;
      const extraParams = this.parseOptionsQueryParams(optPath);
      this.fieldOptionsLoadingKeys.add(cacheKey);
      const sub = this.http
        .get<unknown>(`${this.apiBaseUrl}${pathRoot}`, {
          params: CENTRE_OPTIONS_PATH_ROOTS.has(pathRoot)
            ? { ...CENTRE_OPTIONS_PAGE_PARAMS, ...extraParams }
            : Object.keys(extraParams).length ? extraParams : undefined,
        })
        .pipe(finalize(() => this.fieldOptionsLoadingKeys.delete(cacheKey)))
        .subscribe({
        next: (rows) => {
          const list = unwrapListBody(rows);
          let built = list
            .map((row) => this.toOption(field, row as Record<string, unknown>))
            .filter((x): x is { value: string | number; label: string } => x != null);
          built = this.mergeSeedIntoOptionsList(cacheKey, built);
          this.fieldOptions[cacheKey] = built;
          this.fieldOptionsApiLoaded.add(cacheKey);
          this.applyAutoSelectFlag(field, list as Record<string, unknown>[]);
        },
        error: () => {
          const seedOnly = this.optionSeeds[cacheKey] ? [this.optionSeeds[cacheKey]] : [];
          this.fieldOptions[cacheKey] = seedOnly;
          this.fieldOptionsApiLoaded.add(cacheKey);
        },
      });
      this.optionSubs.push(sub);
    }
    for (const field of this.fieldsForForm) {
      if (field.type !== 'select' || field.options?.length || !field.optionsApiPath) continue;
      const cacheKey = this.optionsCacheKey(field);
      if (!this.fieldOptionsApiLoaded.has(cacheKey) && this.optionSeeds[cacheKey]) {
        this.fieldOptions[cacheKey] = [this.optionSeeds[cacheKey]];
      }
    }
  }

  private optionsCacheKey(field: ReferentielFormField): string {
    return `${field.key}::${field.optionsApiPath ?? ''}`;
  }

  private parseOptionsQueryParams(path: string): Record<string, string> {
    const qIndex = path.indexOf('?');
    if (qIndex < 0) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const part of path.slice(qIndex + 1).split('&')) {
      const [rawKey, rawVal] = part.split('=');
      if (rawKey) {
        out[decodeURIComponent(rawKey)] = decodeURIComponent(rawVal ?? '');
      }
    }
    return out;
  }

  /**
   * En création : injecte la valeur « active » (ex. année scolaire en cours)
   * sans laisser l'utilisateur la choisir.
   */
  private applyAutoSelectFlag(field: ReferentielFormField, rows: Record<string, unknown>[]): void {
    if (!field.autoSelectFlagKey) {
      return;
    }
    const flag = field.autoSelectFlagKey;
    let active = rows.find((r) => r[flag] === true || r[flag] === 1 || r[flag] === 'true');
    if (!active && rows.length === 1) {
      active = rows[0];
    }
    if (!active && rows.length > 0) {
      // Aucune année marquée active : prendre la première pour ne pas bloquer la saisie.
      active = rows[0];
    }
    if (!active) {
      return;
    }
    const opt = this.toOption(field, active);
    if (opt == null) {
      return;
    }
    this.autoSelectResolved.set(field.key, opt.value);
    this.applyCachedAutoSelect(field);
  }

  private applyCachedAutoSelect(field: ReferentielFormField): void {
    if (this.formMode !== 'create' || !field.autoSelectFlagKey || !this.recordForm) {
      return;
    }
    const ctrl = this.recordForm.get(field.key);
    if (!ctrl || (ctrl.value !== null && ctrl.value !== undefined && ctrl.value !== '')) {
      return;
    }
    const cached = this.autoSelectResolved.get(field.key);
    if (cached !== undefined) {
      ctrl.setValue(cached);
      return;
    }
    // Repli : première option disponible (évite un submit silencieux si aucune année « active »).
    const opts = this.fieldOptions[this.optionsCacheKey(field)] ?? [];
    if (opts.length > 0) {
      ctrl.setValue(opts[0].value);
      this.autoSelectResolved.set(field.key, opts[0].value);
    }
  }

  /** Applique toutes les auto-sélections (année scolaire, etc.) sur le formulaire courant. */
  private ensureAutoSelectedFields(): void {
    if (!this.recordForm || this.formMode !== 'create') {
      return;
    }
    for (const field of this.fieldsForForm) {
      if (field.autoSelectFlagKey) {
        this.applyCachedAutoSelect(field);
      }
    }
  }

  private toOption(field: ReferentielFormField, row: Record<string, unknown>): { value: string | number; label: string } | null {
    const valueKey = field.optionValueKey ?? 'id';
    let valueRaw: unknown = row[valueKey];
    if (valueRaw == null && 'id' in row) {
      valueRaw = row['id'];
    }
    if (valueRaw != null && typeof valueRaw === 'object' && !Array.isArray(valueRaw)) {
      const nid = (valueRaw as Record<string, unknown>)['id'];
      if (typeof nid === 'number' || typeof nid === 'string') {
        valueRaw = nid;
      }
    }
    if (typeof valueRaw !== 'string' && typeof valueRaw !== 'number') return null;

    const labelKeys = field.optionLabelKeys ?? ['libelle', 'nom', 'label'];
    const base = refEntityLabelForSelect(row, labelKeys);
    const detail = field.optionDetailPath ? optionDetailValue(row, field.optionDetailPath) : null;
    return {
      value: valueRaw,
      label: detail ? `${base} (${field.optionDetailLabel ? field.optionDetailLabel + ' ' : ''}${detail})` : base,
    };
  }

  private captureOptionSeedsFromRow(row: Record<string, unknown>): void {
    this.optionSeeds = {};
    for (const f of this.fieldsForForm) {
      if (f.type !== 'select') continue;
      const cacheKey = this.optionsCacheKey(f);
      const raw = this.rowValueForFormField(row, f.key);
      if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
        const opt = this.toOption(f, raw as Record<string, unknown>);
        if (opt) {
          this.optionSeeds[cacheKey] = opt;
        }
      }
    }
  }

  private mergeSeedIntoOptionsList(
    cacheKey: string,
    list: Array<{ value: string | number; label: string }>,
  ): Array<{ value: string | number; label: string }> {
    const seed = this.optionSeeds[cacheKey];
    if (!seed) {
      return list;
    }
    if (list.some((x) => String(x.value) === String(seed.value))) {
      return list;
    }
    return [seed, ...list];
  }

  private mergeSeedIntoFieldOptions(cacheKey: string): void {
    const seed = this.optionSeeds[cacheKey];
    if (!seed) {
      return;
    }
    const cur = this.fieldOptions[cacheKey] ?? [];
    if (cur.some((x) => String(x.value) === String(seed.value))) {
      return;
    }
    this.fieldOptions[cacheKey] = [seed, ...cur];
  }
}
