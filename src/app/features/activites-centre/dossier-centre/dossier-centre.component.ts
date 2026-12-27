import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, Inject, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  WORKFLOW_DEEP_LINK_RESOURCE_PARAM,
  clearWorkflowDeepLinkQueryParams,
  readWorkflowDeepLinkRecordId,
} from '@core/workflow/workflow-deep-link.util';
import { unwrapListBody } from '@core/http/unwrap-spring-page';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import { AuthService } from '@services/auth.service';
import { MenaLoadingComponent } from '@shared/mena-loading/mena-loading.component';
import { MenaSearchableSelectComponent } from '@shared/mena-searchable-select/mena-searchable-select.component';
import { MenaContextDashboardComponent } from '@shared/mena-context-dashboard/mena-context-dashboard.component';
import { DossierCentreLiaisonTabComponent } from './dossier-centre-liaison-tab.component';
import {
  liaisonConfigForSection,
  visibleLiaisonSections,
} from './dossier-centre-liaison.config';
import type { DossierCentreLiaisonConfig } from './dossier-centre-liaison.config';
import {
  MenaSelectOption,
  sortByLabel,
  toMenaSelectOptions,
  toMenaSelectOptionsFromPairs,
} from '@shared/mena-searchable-select/mena-select-options.util';
import { catchError, forkJoin, map, Observable, of } from 'rxjs';
import { confirmEditOfOtherAuthor } from '@core/workflow/other-author-edit-confirm.util';

const DOCUMENT_RESOURCE = '/api/documents';

type CentreType = 'alpha' | 'cec' | 'cp' | 'sie';
type WorkflowStatus =
  | 'BROUILLON'
  | 'SOUMIS'
  | 'VALIDEE_COORDONNATEUR'
  | 'VALIDEE_SUPERVISEUR'
  | 'VALIDEE_CENTRALE'
  | 'REJETE'
  | 'RETOURNE';

type Ref = {
  id?: number | null;
  code?: string | null;
  libelle?: string | null;
};

type CentreOption = {
  idCentre?: number | null;
  id?: number | null;
  codeCentre?: string | null;
  codeType?: string | null;
  libelle?: string | null;
  localisationCentre?: string | null;
};

type AppuiRow = {
  id?: number | null;
  centre?: Ref | null;
  partenaire?: Ref | null;
  categorieAppui?: Ref | null;
  codeAppuiPartenaire?: string | null;
  libelleAppuiPartenaire?: string | null;
};

type DocumentRow = {
  id?: number | null;
  centre?: Ref | null;
  natureDocument?: Ref | null;
  typeDocument?: Ref | null;
  codeDocument?: string | null;
  existe?: string | null;
  ajour?: string | null;
  bientenu?: string | null;
  respmethode?: string | null;
  bienrensigne?: string | null;
  workflowStatut?: WorkflowStatus | null;
  workflowEditable?: boolean | null;
  workflowMotifRejet?: string | null;
  workflowCommentaireRetour?: string | null;
};

type DocumentDraftKey = 'existe' | 'ajour' | 'bientenu' | 'bienrensigne';

/** Saisie en ligne d'un type de document encore absent pour le centre. */
type DocumentDraft = { idNatureDocument: number | null } & Record<DocumentDraftKey, string>;

type DocumentGridLine = { typeId: number; label: string; docs: DocumentRow[] };

type AppuiForm = {
  idPartenaire: number | null;
  idCategorieAppui: number | null;
  libelleAppuiPartenaire: string;
};

type DocumentForm = {
  idNatureDocument: number | null;
  idTypeDocument: number | null;
  codeDocument: string;
  existe: string;
  ajour: string;
  bientenu: string;
  respmethode: string;
  bienrensigne: string;
};

type DossierSection = 'appuis' | 'documents' | string;

@Component({
  selector: 'app-dossier-centre',
  standalone: true,
  imports: [
    MenaLoadingComponent,
    CommonModule,
    FormsModule,
    MenaSearchableSelectComponent,
    MenaContextDashboardComponent,
    DossierCentreLiaisonTabComponent,
  ],
  template: `
    <div class="container-fluid">
      <div class="d-sm-flex align-items-center justify-content-between mb-3">
        <div>
          <h1 class="h4 mb-1 text-gray-800">ACTIVITES CENTRE — Dossier centre</h1>
          <p class="small text-muted mb-0">
            Saisie opérationnelle des appuis, partenariats et documents rattachés à un centre (emplacement métier).
            La vue globale transversale est réservée au paramétrage admin central.
          </p>
        </div>
        <button class="btn btn-sm btn-outline-primary mt-2 mt-sm-0" type="button" (click)="reload()" [disabled]="loading || saving">
          Rafraîchir
        </button>
      </div>

      <div *ngIf="errorMessage" class="alert alert-danger py-2">{{ errorMessage }}</div>
      <div *ngIf="successMessage" class="alert alert-success py-2">{{ successMessage }}</div>

      <app-mena-context-dashboard
        module="ACTIVITES"
        subModule="dossier"
        [centreType]="selectedCentreType ? selectedCentreType.toUpperCase() : undefined"
        [centreId]="selectedCentreId"
      />

      <div class="card border-0 shadow-sm mb-3">
        <div class="card-body">
          <div class="form-row">
            <div class="form-group col-md-4 mb-md-0">
              <label class="small text-muted mb-1">Type de centre</label>
              <app-mena-searchable-select
                [(ngModel)]="selectedCentreType"
                (ngModelChange)="onCentreTypeChange()"
                [options]="menaCentreTypeOptions()"
                nullLabel="Sélectionner"
                [searchable]="false"
                [loading]="loading"
              />
            </div>
            <div class="form-group col-md-8 mb-0">
              <label class="small text-muted mb-1">Centre</label>
              <app-mena-searchable-select
                [(ngModel)]="selectedCentreId"
                (ngModelChange)="onCentreChange($event)"
                [options]="menaCentreOptions()"
                [remoteSearch]="searchCentres"
                placeholder="Rechercher un centre (nom ou code)…"
                nullLabel="Sélectionner un centre"
                [disabled]="!selectedCentreType || centresLoading"
                [loading]="centresLoading"
              />
            </div>
          </div>
        </div>
      </div>

      <app-mena-loading *ngIf="loading" message="Chargement du dossier…" [centered]="true" />

      <div *ngIf="!loading && selectedCentreType == null" class="alert alert-info py-2">
        Sélectionner d’abord le type de centre.
      </div>

      <div *ngIf="!loading && selectedCentreType != null && selectedCentreId == null" class="alert alert-info py-2">
        Sélectionner ensuite le centre concerné.
      </div>

      <div *ngIf="!loading && selectedCentreId != null" class="card border-0 shadow-sm mb-3">
        <div class="card-body py-2">
          <div class="d-flex flex-wrap" style="gap: 0.35rem" role="group" aria-label="Sections du dossier centre">
            <button
              type="button"
              class="btn btn-sm"
              [class.btn-primary]="activeSection === 'appuis'"
              [class.btn-outline-primary]="activeSection !== 'appuis'"
              (click)="activeSection = 'appuis'"
            >
              Appuis et partenariats
            </button>
            <button
              type="button"
              class="btn btn-sm"
              [class.btn-primary]="activeSection === 'documents'"
              [class.btn-outline-primary]="activeSection !== 'documents'"
              (click)="activeSection = 'documents'"
            >
              Documents du centre
            </button>
            <button
              *ngFor="let tab of visibleLiaisonTabs"
              type="button"
              class="btn btn-sm"
              [class.btn-primary]="activeSection === tab.section"
              [class.btn-outline-primary]="activeSection !== tab.section"
              (click)="activeSection = tab.section"
            >
              {{ tab.shortLabel }}
            </button>
          </div>
        </div>
      </div>

      <ng-container *ngIf="!loading && selectedCentreId != null">
        <app-dossier-centre-liaison-tab
          *ngIf="activeLiaisonConfig as liaisonCfg"
          [config]="liaisonCfg"
          [centreId]="selectedCentreId"
        />
        <div *ngIf="activeSection === 'appuis'" class="mb-3">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white">
              <h6 class="m-0 font-weight-bold text-primary">Appuis et partenariats</h6>
            </div>
            <div class="card-body">
              <div
                id="appui-form"
                class="border rounded bg-light p-3 mb-3"
                [class.mena-edit-form-active]="editingAppuiId != null"
              >
                <h6 class="font-weight-bold mb-3">{{ editingAppuiId != null ? 'Modifier l’appui' : 'Ajouter un appui' }}</h6>
                <div class="form-row">
                  <div class="form-group col-md-6">
                    <label>Partenaire</label>
                    <app-mena-searchable-select
                      [(ngModel)]="appuiForm.idPartenaire"
                      [options]="menaPartenaireOptions()"
                      nullLabel="Sélectionner"
                      [loading]="loading"
                    />
                  </div>
                  <div class="form-group col-md-6">
                    <label>Catégorie d'appui</label>
                    <app-mena-searchable-select
                      [(ngModel)]="appuiForm.idCategorieAppui"
                      [options]="menaCategorieAppuiOptions()"
                      nullLabel="Sélectionner"
                      [loading]="loading"
                    />
                  </div>
                </div>
                <div class="form-group">
                  <label>Libellé de l'appui</label>
                  <input class="form-control" [(ngModel)]="appuiForm.libelleAppuiPartenaire" maxlength="150" />
                </div>
                <button class="btn btn-sm btn-primary" type="button" (click)="saveAppui()" [disabled]="saving">
                  {{ editingAppuiId != null ? 'Mettre à jour l’appui' : 'Ajouter l’appui' }}
                </button>
                <button
                  *ngIf="editingAppuiId != null"
                  class="btn btn-sm btn-outline-secondary ml-2"
                  type="button"
                  (click)="cancelAppuiEdit()"
                  [disabled]="saving"
                >
                  Annuler
                </button>
              </div>

              <h6 class="font-weight-bold text-muted">Appuis enregistrés</h6>
              <div *ngIf="filteredAppuis.length === 0" class="small text-muted">Aucun appui enregistré pour ce centre.</div>
              <div class="table-responsive" *ngIf="filteredAppuis.length > 0">
                <table class="table table-sm table-bordered">
                  <thead class="thead-light">
                    <tr>
                      <th>Partenaire</th>
                      <th>Catégorie</th>
                      <th>Appui</th>
                      <th class="text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let row of filteredAppuis" [class.mena-row-highlight]="row.id != null && row.id === editingAppuiId">
                      <td>{{ refLabel(row.partenaire) }}</td>
                      <td>{{ refLabel(row.categorieAppui) }}</td>
                      <td>
                        <div>{{ row.libelleAppuiPartenaire || '-' }}</div>
                      </td>
                      <td class="text-center text-nowrap">
                        <button class="btn btn-sm btn-outline-primary mr-1" type="button" (click)="editAppui(row)" [disabled]="saving">Modifier</button>
                        <button class="btn btn-sm btn-outline-danger" type="button" (click)="deleteAppui(row)" [disabled]="saving">Supprimer</button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div *ngIf="activeSection === 'documents'" class="mb-3">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white d-flex justify-content-between align-items-center">
              <h6 class="m-0 font-weight-bold text-primary">Documents du centre</h6>
              <span class="badge" [ngClass]="documentsUpToDate ? 'badge-success' : 'badge-warning'">
                {{ documentsUpToDate ? 'Documents à jour' : 'À compléter' }}
              </span>
            </div>
            <div class="card-body">
              <div
                *ngIf="editingDocumentId != null"
                id="document-form"
                class="border rounded p-3 mb-3 mena-edit-form-active"
              >
                <h6 class="font-weight-bold mb-3">Modifier le document — {{ editingDocumentLabel }}</h6>
                <div class="form-row">
                  <div class="form-group col-md-6">
                    <label>Nature</label>
                    <app-mena-searchable-select
                      [(ngModel)]="documentForm.idNatureDocument"
                      [options]="menaNatureDocumentOptions()"
                      nullLabel="Sélectionner"
                      [loading]="loading"
                    />
                  </div>
                  <div class="form-group col-md-6">
                    <label>Type</label>
                    <app-mena-searchable-select
                      [(ngModel)]="documentForm.idTypeDocument"
                      [options]="menaTypeDocumentOptions()"
                      nullLabel="Sélectionner"
                      [loading]="loading"
                    />
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group col-md-4">
                    <label>Existe</label>
                    <select class="form-control" [(ngModel)]="documentForm.existe">
                      <option value="">Non renseigné</option>
                      <option *ngFor="let option of yesNoOptions" [value]="option">{{ option }}</option>
                    </select>
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group col-md-4">
                    <label>À jour</label>
                    <select class="form-control" [(ngModel)]="documentForm.ajour">
                      <option value="">Non renseigné</option>
                      <option *ngFor="let option of yesNoOptions" [value]="option">{{ option }}</option>
                    </select>
                  </div>
                  <div class="form-group col-md-4">
                    <label>Bien tenu</label>
                    <select class="form-control" [(ngModel)]="documentForm.bientenu">
                      <option value="">Non renseigné</option>
                      <option *ngFor="let option of yesNoOptions" [value]="option">{{ option }}</option>
                    </select>
                  </div>
                  <div class="form-group col-md-4">
                    <label>Bien renseigné</label>
                    <select class="form-control" [(ngModel)]="documentForm.bienrensigne">
                      <option value="">Non renseigné</option>
                      <option *ngFor="let option of yesNoOptions" [value]="option">{{ option }}</option>
                    </select>
                  </div>
                </div>
                <div class="d-flex flex-wrap gap-1">
                  <button
                    *ngIf="canSubmitEditingDocument"
                    class="btn btn-sm btn-primary mr-1"
                    type="button"
                    (click)="saveDocument(true)"
                    [disabled]="saving"
                  >
                    Mettre à jour et soumettre
                  </button>
                  <button
                    class="btn btn-sm mr-1"
                    [class.btn-primary]="!canSubmitEditingDocument"
                    [class.btn-outline-primary]="canSubmitEditingDocument"
                    type="button"
                    (click)="saveDocument()"
                    [disabled]="saving"
                  >
                    {{ canSubmitEditingDocument ? 'Mettre à jour sans soumettre' : 'Mettre à jour le document' }}
                  </button>
                  <button class="btn btn-sm btn-light" type="button" (click)="cancelDocumentEdit()" [disabled]="saving">
                    Annuler
                  </button>
                </div>
              </div>

              <div class="d-flex flex-wrap justify-content-between align-items-center mb-2">
                <div class="small text-muted">
                  Tous les documents prévus sont listés. Renseignez les lignes « Non saisi » puis enregistrez ; le circuit de
                  validation reste le même.
                </div>
                <button
                  *ngIf="filledDraftCount > 0"
                  class="btn btn-sm btn-primary mt-1"
                  type="button"
                  (click)="saveAllDocumentDrafts()"
                  [disabled]="saving"
                >
                  Enregistrer les {{ filledDraftCount }} document(s) renseigné(s)
                </button>
              </div>
              <div *ngIf="typesDocument.length === 0" class="small text-muted">Aucun type de document n’est paramétré.</div>
              <div class="table-responsive" *ngIf="documentGrid.length > 0">
                <table class="table table-sm table-bordered mena-document-grid">
                  <thead class="thead-light">
                    <tr>
                      <th>Document</th>
                      <th>Nature</th>
                      <th>Existe</th>
                      <th>À jour</th>
                      <th>Bien tenu</th>
                      <th>Bien renseigné</th>
                      <th>Validation</th>
                      <th class="text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    <ng-container *ngFor="let line of documentGrid; trackBy: trackGridLine">
                    <tr *ngIf="!line.docs.length" class="mena-document-todo" [attr.id]="'document-type-' + line.typeId">
                      <td class="font-weight-bold">{{ line.label }}</td>
                      <td style="min-width: 150px">
                        <select class="form-control form-control-sm" [(ngModel)]="documentDraft(line.typeId).idNatureDocument" [attr.aria-label]="'Nature — ' + line.label">
                          <option [ngValue]="null">Choisir…</option>
                          <option *ngFor="let n of naturesDocument" [ngValue]="n.id">{{ refLabel(n) }}</option>
                        </select>
                      </td>
                      <td *ngFor="let key of documentDraftKeys" style="min-width: 90px">
                        <select class="form-control form-control-sm" [(ngModel)]="documentDraft(line.typeId)[key]" [attr.aria-label]="key + ' — ' + line.label">
                          <option value="">—</option>
                          <option *ngFor="let option of yesNoOptions" [value]="option">{{ option }}</option>
                        </select>
                      </td>
                      <td><span class="badge badge-light">Non saisi</span></td>
                      <td class="text-center text-nowrap">
                        <button
                          class="btn btn-sm btn-outline-primary"
                          type="button"
                          (click)="saveDocumentDraft(line.typeId)"
                          [disabled]="saving || !draftFilled(line.typeId)"
                          [title]="draftFilled(line.typeId) ? 'Enregistrer ce document' : 'Choisissez la nature et indiquez au moins « Existe »'"
                        >
                          Enregistrer
                        </button>
                      </td>
                    </tr>
                    <tr
                      *ngFor="let row of line.docs; trackBy: trackDocument"
                      [class.mena-row-highlight]="row.id != null && row.id === highlightedDocumentId"
                      [attr.id]="row.id != null ? 'document-row-' + row.id : null"
                    >
                      <td class="font-weight-bold">{{ refLabel(row.typeDocument) }}</td>
                      <td>{{ refLabel(row.natureDocument) }}</td>
                      <td>{{ row.existe || '-' }}</td>
                      <td>{{ row.ajour || '-' }}</td>
                      <td>{{ row.bientenu || '-' }}</td>
                      <td>{{ row.bienrensigne || '-' }}</td>
                      <td>
                        <span class="badge" [ngClass]="documentWorkflowBadge(row)" [title]="documentWorkflowTooltip(row)">
                          {{ documentWorkflowLabel(row) }}
                        </span>
                      </td>
                      <td class="text-center text-nowrap">
                        <button
                          class="btn btn-sm btn-outline-primary mr-1"
                          type="button"
                          (click)="editDocument(row)"
                          [disabled]="saving || !documentEditable(row)"
                          [title]="documentLockReason(row) || 'Modifier le document'"
                        >
                          Modifier
                        </button>
                        <button class="btn btn-sm btn-outline-warning mr-1" type="button" (click)="submitDocument(row)" *ngIf="canSubmitDocument(row)" [disabled]="saving">Soumettre</button>
                        <button class="btn btn-sm btn-outline-success mr-1" type="button" (click)="validateDocument(row)" *ngIf="canDecideDocument(row)" [disabled]="saving">Valider</button>
                        <button class="btn btn-sm btn-outline-danger mr-1" type="button" (click)="rejectDocument(row)" *ngIf="canDecideDocument(row)" [disabled]="saving">Rejeter</button>
                        <button class="btn btn-sm btn-outline-secondary mr-1" type="button" (click)="returnDocument(row)" *ngIf="canDecideDocument(row)" [disabled]="saving">Retourner</button>
                        <button class="btn btn-sm btn-outline-danger" type="button" (click)="deleteDocument(row)" [disabled]="saving || !documentEditable(row)">Supprimer</button>
                      </td>
                    </tr>
                    </ng-container>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </ng-container>
    </div>
  `,
})
export class DossierCentreComponent implements OnInit {
  readonly yesNoOptions = ['Oui', 'Non'];
  readonly centreTypeOptions: Array<{ value: CentreType; label: string }> = [
    { value: 'alpha', label: 'Alpha' },
    { value: 'cec', label: 'CEC' },
    { value: 'cp', label: 'CP' },
    { value: 'sie', label: 'SIE' },
  ];
  private readonly centreApiByType: Record<CentreType, string> = {
    alpha: '/api/alpha',
    cec: '/api/cec',
    cp: '/api/cp',
    sie: '/api/sie',
  };

  centres: CentreOption[] = [];
  appuis: AppuiRow[] = [];
  documents: DocumentRow[] = [];
  partenaires: Ref[] = [];
  categoriesAppui: Ref[] = [];
  naturesDocument: Ref[] = [];
  typesDocument: Ref[] = [];

  selectedCentreType: CentreType | null = null;
  selectedCentreId: number | null = null;
  activeSection: DossierSection = 'appuis';
  loading = false;
  centresLoading = false;
  saving = false;
  errorMessage: string | null = null;
  successMessage: string | null = null;
  editingDocumentId: number | null = null;
  /** Document ciblé par un lien d'alerte (cloche, tableau de bord). */
  highlightedDocumentId: number | null = null;
  private pendingDocumentDeepLinkId: number | null = null;
  private documentStatusesReady = false;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  appuiForm: AppuiForm = this.emptyAppuiForm();
  documentForm: DocumentForm = this.emptyDocumentForm();

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
  ) {}

  ngOnInit(): void {
    this.reload();
    // Écoute aussi les liens reçus alors que la page est déjà ouverte (clic dans la cloche).
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      const recordId = readWorkflowDeepLinkRecordId(this.route);
      const resource = this.route.snapshot.queryParamMap.get(WORKFLOW_DEEP_LINK_RESOURCE_PARAM)?.trim();
      if (recordId == null || (resource && resource !== DOCUMENT_RESOURCE)) {
        return;
      }
      this.pendingDocumentDeepLinkId = recordId;
      this.tryOpenDocumentDeepLink();
    });
  }

  get filteredAppuis(): AppuiRow[] {
    if (this.selectedCentreId == null) return [];
    return this.appuis.filter((row) => row.centre?.id === this.selectedCentreId);
  }

  get filteredDocuments(): DocumentRow[] {
    if (this.selectedCentreId == null) return [];
    return this.documents.filter((row) => row.centre?.id === this.selectedCentreId);
  }

  readonly documentDraftKeys: readonly DocumentDraftKey[] = ['existe', 'ajour', 'bientenu', 'bienrensigne'];
  private documentDrafts: Record<number, DocumentDraft> = {};

  /**
   * Grille « tous les documents prévus » : une ligne par type de document paramétré (type_document),
   * avec les documents déjà saisis pour ce type, ou une ligne à renseigner s'il n'y en a pas.
   */
  get documentGrid(): DocumentGridLine[] {
    if (this.selectedCentreId == null) return [];
    const docs = this.filteredDocuments;
    const lines: DocumentGridLine[] = this.typesDocument
      .filter((t) => t.id != null)
      .map((t) => ({
        typeId: t.id as number,
        label: this.refLabel(t),
        docs: docs.filter((d) => d.typeDocument?.id === t.id),
      }));
    const known = new Set(lines.map((l) => l.typeId));
    const orphans = docs.filter((d) => d.typeDocument?.id == null || !known.has(d.typeDocument.id));
    if (orphans.length) {
      lines.push({ typeId: -1, label: 'Autres documents', docs: orphans });
    }
    return lines;
  }

  trackGridLine = (_: number, line: DocumentGridLine) => line.typeId;
  trackDocument = (_: number, row: DocumentRow) => row.id;

  documentDraft(typeId: number): DocumentDraft {
    return (this.documentDrafts[typeId] ??= {
      idNatureDocument: this.naturesDocument.length === 1 ? (this.naturesDocument[0].id ?? null) : null,
      existe: '',
      ajour: '',
      bientenu: '',
      bienrensigne: '',
    });
  }

  draftFilled(typeId: number): boolean {
    const d = this.documentDrafts[typeId];
    return !!d && d.idNatureDocument != null && !!d.existe;
  }

  get filledDraftCount(): number {
    return this.documentGrid.filter((l) => !l.docs.length && this.draftFilled(l.typeId)).length;
  }

  private draftPayload(typeId: number) {
    const d = this.documentDrafts[typeId];
    return {
      idCentre: this.selectedCentreId,
      idNatureDocument: d.idNatureDocument,
      idTypeDocument: typeId,
      codeDocument: null,
      existe: this.clean(d.existe),
      ajour: this.clean(d.ajour),
      bientenu: this.clean(d.bientenu),
      respmethode: null,
      bienrensigne: this.clean(d.bienrensigne),
    };
  }

  saveDocumentDraft(typeId: number): void {
    if (this.selectedCentreId == null || !this.draftFilled(typeId)) {
      this.errorMessage = 'Choisissez la nature et indiquez au moins « Existe » pour ce document.';
      return;
    }
    this.saving = true;
    this.errorMessage = null;
    this.http.post(`${this.apiBaseUrl}/api/documents`, this.draftPayload(typeId)).subscribe({
      next: () => {
        this.saving = false;
        delete this.documentDrafts[typeId];
        this.successMessage = 'Document enregistré.';
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  saveAllDocumentDrafts(): void {
    if (this.selectedCentreId == null) return;
    const typeIds = this.documentGrid.filter((l) => !l.docs.length && this.draftFilled(l.typeId)).map((l) => l.typeId);
    if (!typeIds.length) return;
    this.saving = true;
    this.errorMessage = null;
    forkJoin(
      typeIds.map((typeId) =>
        this.http.post(`${this.apiBaseUrl}/api/documents`, this.draftPayload(typeId)).pipe(
          map(() => ({ typeId, error: null as string | null })),
          catchError((err: HttpErrorResponse) => of({ typeId, error: this.httpError(err) })),
        ),
      ),
    ).subscribe((results) => {
      this.saving = false;
      const ok = results.filter((r) => r.error == null);
      for (const r of ok) delete this.documentDrafts[r.typeId];
      const failed = results.filter((r) => r.error != null);
      this.successMessage = ok.length ? `${ok.length} document(s) enregistré(s).` : null;
      this.errorMessage = failed.length ? `${failed.length} document(s) non enregistré(s) : ${failed[0].error}` : null;
      this.reload();
    });
  }

  get documentsUpToDate(): boolean {
    const rows = this.filteredDocuments;
    return rows.length > 0 && rows.every((row) => this.isYes(row.existe) && this.isYes(row.ajour));
  }

  get visibleLiaisonTabs(): DossierCentreLiaisonConfig[] {
    return visibleLiaisonSections(this.selectedCentreType);
  }

  get activeLiaisonConfig(): DossierCentreLiaisonConfig | undefined {
    return liaisonConfigForSection(this.activeSection);
  }

  reload(): void {
    this.loading = true;
    this.documentStatusesReady = false;
    this.errorMessage = null;
    forkJoin({
      appuis: this.http.get<unknown>(`${this.apiBaseUrl}/api/appui-partenaire`),
      documents: this.http.get<unknown>(`${this.apiBaseUrl}/api/documents`),
      partenaires: this.http.get<unknown>(`${this.apiBaseUrl}/api/Partenaires`),
      categoriesAppui: this.http.get<unknown>(`${this.apiBaseUrl}/api/categorieappuis`),
      naturesDocument: this.http.get<unknown>(`${this.apiBaseUrl}/api/naturedocument`),
      typesDocument: this.http.get<unknown>(`${this.apiBaseUrl}/api/TypeDocuments`),
    }).subscribe({
      next: (res) => {
        this.appuis = unwrapListBody(res.appuis) as AppuiRow[];
        this.documents = unwrapListBody(res.documents) as DocumentRow[];
        this.partenaires = sortByLabel(
          unwrapListBody(res.partenaires).map((row) => this.refFromAny(row, 'libellePartenaire')),
          (r) => this.refLabel(r),
        );
        this.categoriesAppui = sortByLabel(
          unwrapListBody(res.categoriesAppui).map((row) => this.refFromAny(row, 'libelleCategorieAppui')),
          (r) => this.refLabel(r),
        );
        this.naturesDocument = sortByLabel(
          unwrapListBody(res.naturesDocument).map((row) => this.refFromAny(row, 'libelleNatureDocument')),
          (r) => this.refLabel(r),
        );
        this.typesDocument = sortByLabel(
          unwrapListBody(res.typesDocument).map((row) => this.refFromAny(row, 'libelleTypeDocument')),
          (r) => this.refLabel(r),
        );
        this.loading = false;
        this.loadDocumentWorkflowStatuses();
        if (this.selectedCentreType) {
          this.loadCentresForType(this.selectedCentreType);
        }
      },
      error: (err: HttpErrorResponse) => {
        this.loading = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  onCentreTypeChange(): void {
    this.selectedCentreId = null;
    this.centres = [];
    this.onCentreChange();
    if (this.selectedCentreType) {
      this.loadCentresForType(this.selectedCentreType);
    }
  }

  /**
   * Recherche serveur des centres du type choisi (nom, code) : remplace le téléchargement complet
   * (jusqu'à 2000 centres, tronqué au-delà). Les centres trouvés restent dans {@link centres}.
   */
  readonly searchCentres = (q: string): Observable<MenaSelectOption[]> => {
    const type = this.selectedCentreType;
    if (!type) {
      return of([]);
    }
    return this.fetchCentres(type, { page: '0', size: '20', sort: 'id,asc', ...(q ? { q } : {}) }).pipe(
      map((found) => toMenaSelectOptions(sortByLabel(found, (c) => this.centreLabel(c)), (c) => this.centreId(c), (c) => this.centreLabel(c))),
    );
  };

  private fetchCentres(type: CentreType, params: Record<string, string>): Observable<CentreOption[]> {
    return this.http.get<unknown>(`${this.apiBaseUrl}${this.centreApiByType[type]}`, { params }).pipe(
      map((body) => unwrapListBody(body) as CentreOption[]),
      map((found) => {
        for (const c of found) {
          if (!this.centres.some((x) => this.centreId(x) === this.centreId(c))) {
            this.centres = [...this.centres, c];
          }
        }
        return found;
      }),
    );
  }

  /** Centre déjà choisi (lien direct) : chargement ciblé de son libellé, la liste se fait par recherche. */
  private loadCentresForType(type: CentreType): void {
    if (this.selectedCentreId == null || this.centres.some((c) => this.centreId(c) === this.selectedCentreId)) {
      return;
    }
    this.centresLoading = true;
    this.fetchCentres(type, { page: '0', size: '1', id: String(this.selectedCentreId) }).subscribe({
      next: () => {
        this.centresLoading = false;
      },
      error: (err: HttpErrorResponse) => {
        this.centresLoading = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  onCentreChange(rawCentreId: number | string | null = this.selectedCentreId): void {
    if (rawCentreId != null && rawCentreId !== '') {
      const n = Number(rawCentreId);
      this.selectedCentreId = Number.isFinite(n) ? Math.trunc(n) : null;
    }
    this.cancelAppuiEdit();
    this.cancelDocumentEdit();
    this.documentDrafts = {};
    this.successMessage = null;
    this.errorMessage = null;
  }

  /** Appui en cours de modification (null = formulaire d'ajout). */
  editingAppuiId: number | null = null;

  editAppui(row: AppuiRow): void {
    if (row.id == null) return;
    this.editingAppuiId = row.id;
    this.appuiForm = {
      idPartenaire: row.partenaire?.id ?? null,
      idCategorieAppui: row.categorieAppui?.id ?? null,
      libelleAppuiPartenaire: row.libelleAppuiPartenaire ?? '',
    };
    this.successMessage = null;
    this.errorMessage = null;
    setTimeout(() => document.getElementById('appui-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  cancelAppuiEdit(): void {
    this.editingAppuiId = null;
    this.appuiForm = this.emptyAppuiForm();
  }

  saveAppui(): void {
    if (this.selectedCentreId == null || this.appuiForm.idPartenaire == null || this.appuiForm.idCategorieAppui == null) {
      this.errorMessage = 'Centre, partenaire et catégorie d’appui sont obligatoires.';
      return;
    }
    this.saving = true;
    this.errorMessage = null;
    const body = {
      idCentre: this.selectedCentreId,
      idPartenaire: this.appuiForm.idPartenaire,
      idCategorieAppui: this.appuiForm.idCategorieAppui,
      libelleAppuiPartenaire: this.appuiForm.libelleAppuiPartenaire.trim(),
    };
    const editing = this.editingAppuiId;
    const request$ =
      editing != null
        ? this.http.put(`${this.apiBaseUrl}/api/appui-partenaire/${editing}`, body)
        : this.http.post(`${this.apiBaseUrl}/api/appui-partenaire`, body);
    request$.subscribe({
      next: () => {
        this.saving = false;
        this.successMessage = editing != null ? 'Appui mis à jour.' : 'Appui enregistré.';
        this.cancelAppuiEdit();
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  deleteAppui(row: AppuiRow): void {
    if (row.id == null || !window.confirm('Supprimer cet appui ?')) return;
    this.saving = true;
    this.http.delete(`${this.apiBaseUrl}/api/appui-partenaire/${row.id}`).subscribe({
      next: () => {
        this.saving = false;
        this.successMessage = 'Appui supprimé.';
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  /** Document en cours de modification qui peut être soumis par l'utilisateur (brouillon ou retourné). */
  get canSubmitEditingDocument(): boolean {
    if (this.editingDocumentId == null) return false;
    const row = this.documents.find((d) => d.id === this.editingDocumentId);
    return row != null && this.canSubmitDocument(row);
  }

  /**
   * @param submitAfter vrai : la mise à jour est suivie de la soumission (le document repart en validation).
   * Sinon le statut ne change pas : un document retourné reste « Retourné » jusqu'à sa soumission.
   */
  saveDocument(submitAfter = false): void {
    if (this.selectedCentreId == null || this.documentForm.idNatureDocument == null || this.documentForm.idTypeDocument == null) {
      this.errorMessage = 'Centre, nature et type de document sont obligatoires.';
      return;
    }
    this.saving = true;
    this.errorMessage = null;
    const payload = {
      idCentre: this.selectedCentreId,
      idNatureDocument: this.documentForm.idNatureDocument,
      idTypeDocument: this.documentForm.idTypeDocument,
      codeDocument: null,
      existe: this.clean(this.documentForm.existe),
      ajour: this.clean(this.documentForm.ajour),
      bientenu: this.clean(this.documentForm.bientenu),
      respmethode: this.clean(this.documentForm.respmethode),
      bienrensigne: this.clean(this.documentForm.bienrensigne),
    };
    const request =
      this.editingDocumentId == null
        ? this.http.post(`${this.apiBaseUrl}/api/documents`, payload)
        : this.http.put(`${this.apiBaseUrl}/api/documents/${this.editingDocumentId}`, payload);
    const editedId = this.editingDocumentId;
    const editedRow = editedId == null ? undefined : this.documents.find((d) => d.id === editedId);
    request.subscribe({
      next: () => {
        this.saving = false;
        this.cancelDocumentEdit();
        if (submitAfter && editedId != null) {
          this.highlightedDocumentId = editedId;
          this.runDocumentWorkflow('soumettre', editedId, {}, 'Document mis à jour et soumis pour validation.');
          return;
        }
        this.successMessage = editedId == null ? 'Document enregistré.' : this.updatedDocumentMessage(editedRow);
        if (editedId != null) this.highlightedDocumentId = editedId;
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  get editingDocumentLabel(): string {
    const row = this.documents.find((d) => d.id === this.editingDocumentId);
    return row ? this.refLabel(row.typeDocument) : '';
  }

  editDocument(row: DocumentRow): void {
    if (!this.documentEditable(row)) return;
    if (!confirmEditOfOtherAuthor(this.auth, row as unknown as Record<string, unknown>)) return;
    this.editingDocumentId = row.id ?? null;
    this.highlightedDocumentId = row.id ?? null;
    this.successMessage = null;
    // Le formulaire est en haut de la carte : on l'amène à l'écran pour que le clic ait un effet visible.
    setTimeout(() => {
      const form = document.getElementById('document-form');
      form?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      form?.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
    });
    this.documentForm = {
      idNatureDocument: row.natureDocument?.id ?? null,
      idTypeDocument: row.typeDocument?.id ?? null,
      codeDocument: row.codeDocument ?? '',
      existe: row.existe ?? '',
      ajour: row.ajour ?? '',
      bientenu: row.bientenu ?? '',
      respmethode: row.respmethode ?? '',
      bienrensigne: row.bienrensigne ?? '',
    };
  }

  cancelDocumentEdit(): void {
    if (this.editingDocumentId != null && this.highlightedDocumentId === this.editingDocumentId) {
      this.highlightedDocumentId = null;
    }
    this.editingDocumentId = null;
    this.documentForm = this.emptyDocumentForm();
  }

  deleteDocument(row: DocumentRow): void {
    if (!this.documentEditable(row)) return;
    if (row.id == null || !window.confirm('Supprimer ce document ?')) return;
    this.saving = true;
    this.http.delete(`${this.apiBaseUrl}/api/documents/${row.id}`).subscribe({
      next: () => {
        this.saving = false;
        this.successMessage = 'Document supprimé.';
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  menaCentreTypeOptions() {
    return toMenaSelectOptionsFromPairs(this.centreTypeOptions);
  }

  menaCentreOptions() {
    return toMenaSelectOptions(this.centres, (c) => this.centreId(c), (c) => this.centreLabel(c));
  }

  menaPartenaireOptions() {
    return toMenaSelectOptions(this.partenaires, (p) => p.id ?? null, (p) => this.refLabel(p));
  }

  menaCategorieAppuiOptions() {
    return toMenaSelectOptions(this.categoriesAppui, (c) => c.id ?? null, (c) => this.refLabel(c));
  }

  menaNatureDocumentOptions() {
    return toMenaSelectOptions(this.naturesDocument, (n) => n.id ?? null, (n) => this.refLabel(n));
  }

  menaTypeDocumentOptions() {
    return toMenaSelectOptions(this.typesDocument, (t) => t.id ?? null, (t) => this.refLabel(t));
  }

  /** « CODE · Nom » : le code permet de distinguer des centres de même nom (retour de tests). */
  centreLabel(centre: CentreOption): string {
    const code = centre.codeCentre?.trim() ?? '';
    const name = centre.libelle?.trim() || centre.localisationCentre?.trim() || '';
    if (code && name && !name.includes(code)) return `${code} · ${name}`;
    return name || code || 'Sans libellé';
  }

  centreId(centre: CentreOption): number | null {
    return centre.idCentre ?? centre.id ?? null;
  }

  refLabel(ref: Ref | null | undefined): string {
    if (!ref) return '-';
    return ref.libelle?.trim() || 'Sans libellé';
  }

  documentEditable(row: DocumentRow): boolean {
    if (typeof row.workflowEditable === 'boolean') {
      return row.workflowEditable;
    }
    const status = row.workflowStatut ?? 'BROUILLON';
    return status === 'BROUILLON' || status === 'RETOURNE';
  }

  /** Pourquoi « Modifier » est grisé (info-bulle), vide si le document est modifiable. */
  documentLockReason(row: DocumentRow): string {
    if (this.documentEditable(row)) return '';
    return row.workflowStatut === 'RETOURNE'
      ? 'Document renvoyé pour correction : seul le conseiller qui l’a saisi peut le modifier.'
      : 'Document soumis ou validé : il n’est plus modifiable.';
  }

  documentWorkflowLabel(row: DocumentRow): string {
    const status = row.workflowStatut ?? 'BROUILLON';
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

  documentWorkflowBadge(row: DocumentRow): string {
    const status = row.workflowStatut ?? 'BROUILLON';
    switch (status) {
      case 'VALIDEE_CENTRALE':
        return 'badge-success';
      case 'VALIDEE_SUPERVISEUR':
        return 'badge-primary';
      case 'VALIDEE_COORDONNATEUR':
        return 'badge-info';
      case 'SOUMIS':
        return 'badge-warning';
      case 'REJETE':
        return 'badge-danger';
      case 'BROUILLON':
      case 'RETOURNE':
        return 'badge-secondary';
      default: {
        const _exhaustive: never = status;
        return _exhaustive;
      }
    }
  }

  documentWorkflowTooltip(row: DocumentRow): string {
    const motif = row.workflowMotifRejet?.trim();
    if (motif) return `Motif rejet : ${motif}`;
    const commentaire = row.workflowCommentaireRetour?.trim();
    if (commentaire) return `Commentaire retour : ${commentaire}`;
    return this.documentWorkflowLabel(row);
  }

  canSubmitDocument(row: DocumentRow): boolean {
    return (
      row.id != null &&
      this.documentEditable(row) &&
      this.auth.hasPermission('SAISIE_DONNEES:MODIFIER')
    );
  }

  canDecideDocument(row: DocumentRow): boolean {
    return row.id != null && this.nextDocumentValidationStatus(row) != null;
  }

  submitDocument(row: DocumentRow): void {
    if (row.id == null) return;
    this.runDocumentWorkflow('soumettre', row.id, {});
  }

  validateDocument(row: DocumentRow): void {
    if (row.id == null) return;
    this.runDocumentWorkflow('valider', row.id, {});
  }

  rejectDocument(row: DocumentRow): void {
    if (row.id == null) return;
    const motif = window.prompt('Motif du rejet (obligatoire)');
    if (motif == null) return;
    if (!motif.trim()) {
      this.errorMessage = 'Le motif de rejet est obligatoire.';
      return;
    }
    this.runDocumentWorkflow('rejeter', row.id, { motif: motif.trim() });
  }

  returnDocument(row: DocumentRow): void {
    if (row.id == null) return;
    const commentaire = window.prompt('Commentaire de retour (facultatif)', '');
    if (commentaire == null) return;
    this.runDocumentWorkflow('retourner', row.id, { commentaire: commentaire.trim() || null });
  }

  private refFromAny(raw: unknown, specificLibelleKey: string): Ref {
    const row = raw as Record<string, unknown>;
    const libelle = row['libelle'] ?? row[specificLibelleKey];
    return {
      id: typeof row['id'] === 'number' ? row['id'] : null,
      code: null,
      libelle: libelle != null ? String(libelle) : null,
    };
  }

  /**
   * Lien d'alerte vers un document : sélectionne son type de centre et son centre, ouvre l'onglet Documents,
   * met la ligne en évidence et ouvre le formulaire si le document est modifiable par l'utilisateur.
   */
  private tryOpenDocumentDeepLink(): void {
    const recordId = this.pendingDocumentDeepLinkId;
    if (recordId == null || this.loading || !this.documentStatusesReady) {
      return;
    }
    this.pendingDocumentDeepLinkId = null;
    clearWorkflowDeepLinkQueryParams(this.route, this.router);
    const row = this.documents.find((candidate) => candidate.id === recordId);
    const centreId = row?.centre?.id ?? null;
    if (!row || centreId == null) {
      this.errorMessage = 'Ce document est introuvable ou n’est plus dans votre périmètre.';
      return;
    }
    const focus = () => {
      this.selectedCentreId = centreId;
      this.activeSection = 'documents';
      this.highlightedDocumentId = recordId;
      this.errorMessage = null;
      this.successMessage = null;
      if (this.documentEditable(row)) {
        this.editDocument(row); // amène le formulaire à l'écran
        return;
      }
      this.cancelDocumentEdit();
      this.highlightedDocumentId = recordId;
      setTimeout(() => {
        document.getElementById(`document-row-${recordId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    };
    if (this.selectedCentreId === centreId) {
      focus();
      return;
    }
    // Le document ne porte pas le type de son centre : une requête ciblée (?id=) par type suffit à le retrouver.
    this.centresLoading = true;
    const types = Object.keys(this.centreApiByType) as CentreType[];
    forkJoin(
      types.map((type) =>
        this.http
          .get<unknown>(`${this.apiBaseUrl}${this.centreApiByType[type]}`, {
            params: { page: '0', size: '1', id: String(centreId) },
          })
          .pipe(catchError(() => of(null))),
      ),
    ).subscribe((bodies) => {
      this.centresLoading = false;
      const index = bodies.findIndex(
        (body) => body != null && (unwrapListBody(body) as CentreOption[]).some((c) => this.centreId(c) === centreId),
      );
      if (index < 0) {
        this.errorMessage = 'Le centre de ce document est introuvable dans votre périmètre.';
        return;
      }
      this.selectedCentreType = types[index];
      this.centres = sortByLabel(unwrapListBody(bodies[index]) as CentreOption[], (c) => this.centreLabel(c));
      focus();
    });
  }

  private loadDocumentWorkflowStatuses(): void {
    const ids = this.documents
      .map((row) => row.id)
      .filter((id): id is number => id != null);
    if (!ids.length) {
      this.documentStatusesReady = true;
      this.tryOpenDocumentDeepLink();
      return;
    }
    this.http.get<Record<string, Partial<DocumentRow>>>(`${this.apiBaseUrl}/api/saisie-workflows/statuses`, {
      params: {
        resource: '/api/documents',
        ids: ids.join(','),
      },
    }).subscribe({
      next: (statuses) => {
        this.documents = this.documents.map((row) => {
          const status = row.id == null ? null : statuses[String(row.id)];
          return status ? { ...row, ...status } : row;
        });
        this.documentStatusesReady = true;
        this.tryOpenDocumentDeepLink();
      },
      error: () => {
        /* La page reste utilisable sans statuts workflow. */
        this.documentStatusesReady = true;
        this.tryOpenDocumentDeepLink();
      },
    });
  }

  private nextDocumentValidationStatus(row: DocumentRow): WorkflowStatus | null {
    if (!this.auth.hasPermission('SAISIE_DONNEES:VALIDER')) {
      return null;
    }
    const status = row.workflowStatut ?? 'BROUILLON';
    switch (status) {
      case 'SOUMIS':
        return this.hasValidatorRole(['COORDONNATEUR']) ? 'VALIDEE_COORDONNATEUR' : null;
      case 'VALIDEE_COORDONNATEUR':
        return this.hasValidatorRole(['SUPERVISEUR']) ? 'VALIDEE_SUPERVISEUR' : null;
      case 'VALIDEE_SUPERVISEUR':
        return this.hasValidatorRole(['SUPERVISEUR_AENF', 'DIRECTEUR']) ? 'VALIDEE_CENTRALE' : null;
      case 'BROUILLON':
      case 'VALIDEE_CENTRALE':
      case 'REJETE':
      case 'RETOURNE':
        return null;
      default: {
        const _exhaustive: never = status;
        return _exhaustive;
      }
    }
  }

  /** Message après une mise à jour sans soumission : dit clairement ce qu'il reste à faire. */
  private updatedDocumentMessage(row: DocumentRow | undefined): string {
    const status = row?.workflowStatut ?? 'BROUILLON';
    if (status !== 'RETOURNE' && status !== 'BROUILLON') {
      return 'Document mis à jour.';
    }
    const etat = status === 'RETOURNE' ? 'reste « Retourné »' : 'reste en brouillon';
    if (row && this.canSubmitDocument(row)) {
      return `Document mis à jour. Il ${etat} tant qu'il n'est pas soumis : cliquez sur « Soumettre » pour l'envoyer en validation.`;
    }
    return `Document mis à jour. Il ${etat} : le conseiller doit maintenant le soumettre pour qu'il reparte en validation.`;
  }

  private runDocumentWorkflow(
    action: 'soumettre' | 'valider' | 'rejeter' | 'retourner',
    recordId: number,
    payload: Record<string, unknown>,
    successOverride?: string,
  ): void {
    this.saving = true;
    this.errorMessage = null;
    this.http.put(`${this.apiBaseUrl}/api/saisie-workflows/${action}`, payload, {
      params: {
        resource: '/api/documents',
        recordId,
        feature: 'SAISIE_DONNEES',
      },
    }).subscribe({
      next: () => {
        this.saving = false;
        this.successMessage = successOverride ?? (
          action === 'soumettre'
            ? 'Document soumis pour validation.'
            : action === 'valider'
              ? 'Document validé.'
              : action === 'rejeter'
                ? 'Document rejeté.'
                : 'Document retourné pour correction.');
        // Recharge aussi les valeurs saisies (ex. après « Mettre à jour et soumettre »).
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        this.errorMessage = this.httpError(err);
      },
    });
  }

  private hasValidatorRole(roles: string[]): boolean {
    return this.auth.hasAnyRole([...roles, 'ADMIN', 'SUPER_ADMIN', 'SUPER_ROOT']);
  }

  private emptyAppuiForm(): AppuiForm {
    return {
      idPartenaire: null,
      idCategorieAppui: null,
      libelleAppuiPartenaire: '',
    };
  }

  private emptyDocumentForm(): DocumentForm {
    return {
      idNatureDocument: null,
      idTypeDocument: null,
      codeDocument: '',
      existe: '',
      ajour: '',
      bientenu: '',
      respmethode: '',
      bienrensigne: '',
    };
  }

  private isYes(value: string | null | undefined): boolean {
    return (value ?? '').trim().toLowerCase() === 'oui';
  }

  private clean(value: string): string | null {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }

  private httpError(err: HttpErrorResponse): string {
    const body = err.error as { message?: string } | string | null;
    if (typeof body === 'object' && body?.message) return body.message;
    if (typeof body === 'string' && body.trim()) return body;
    return err.message || 'Une erreur est survenue.';
  }
}
