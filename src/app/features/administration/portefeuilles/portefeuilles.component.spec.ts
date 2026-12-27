import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import { AuthService } from '@services/auth.service';
import { PortefeuilleOverview, PortefeuillesComponent } from './portefeuilles.component';

const API = 'http://api.test';

const overview: PortefeuilleOverview = {
  idIep: 1,
  nomIep: 'IEP Cocody',
  nonAttribues: 3,
  auteurs: [
    { login: 'c1', libelle: 'Conseiller 1', actif: true, role: 'CONSEILLER', nbCentres: 5, conseillerDeLIep: true },
  ],
  conseillers: [
    { login: 'c1', libelle: 'Conseiller 1', actif: true, role: 'CONSEILLER', nbCentres: 5 },
    { login: 'c2', libelle: 'Conseiller 2', actif: true, role: 'CONSEILLER', nbCentres: 0 },
  ],
};

describe('PortefeuillesComponent', () => {
  let fixture: ComponentFixture<PortefeuillesComponent>;
  let component: PortefeuillesComponent;
  let http: HttpTestingController;
  let permissions: string[];

  beforeEach(async () => {
    permissions = ['ADMIN_PORTEFEUILLES:LIRE', 'ADMIN_PORTEFEUILLES:MODIFIER'];
    await TestBed.configureTestingModule({
      imports: [PortefeuillesComponent, HttpClientTestingModule],
      providers: [
        { provide: API_BASE_URL, useValue: API },
        {
          provide: AuthService,
          useValue: {
            currentSession: { roles: ['COORDONNATEUR'] },
            hasPermission: (p: string) => permissions.includes(p),
            hasAnyPermission: (ps: string[]) => ps.some((p) => permissions.includes(p)),
            hasRole: () => false,
            hasAnyRole: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(PortefeuillesComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  /** Démarrage avec une seule IEP : sélection automatique et chargement de la vue + journal. */
  function startWithSingleIep(): void {
    fixture.detectChanges();
    http.expectOne(`${API}/api/portefeuilles/ieps`).flush([{ id: 1, nomIep: 'IEP Cocody', nomDrena: 'DRENA Abidjan' }]);
    http.expectOne(`${API}/api/portefeuilles/1`).flush(overview);
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/journal`).flush({ content: [], totalElements: 0 });
  }

  afterEach(() => http.verify());

  it("pagine le journal des transferts (page et taille envoyées au serveur)", () => {
    fixture.detectChanges();
    http.expectOne(`${API}/api/portefeuilles/ieps`).flush([{ id: 1, nomIep: "IEP Cocody", nomDrena: null }]);
    http.expectOne(`${API}/api/portefeuilles/1`).flush(overview);
    const first = http.expectOne((r) => r.url === `${API}/api/portefeuilles/journal`);
    expect(first.request.params.get("page")).toBe("0");
    expect(first.request.params.get("size")).toBe("10");
    first.flush({ content: [], totalElements: 35 });
    expect(component.journalTotal).toBe(35);
    component.loadJournal(2);
    const third = http.expectOne((r) => r.url === `${API}/api/portefeuilles/journal`);
    expect(third.request.params.get("page")).toBe("2");
    third.flush({ content: [], totalElements: 35 });
    expect(component.journalPage).toBe(2);
    component.onJournalSizeChange(20);
    const resized = http.expectOne((r) => r.url === `${API}/api/portefeuilles/journal`);
    expect(resized.request.params.get("page")).toBe("0");
    expect(resized.request.params.get("size")).toBe("20");
    resized.flush({ content: [], totalElements: 35 });
  });

  it('sélectionne automatiquement l’unique IEP du coordonnateur', () => {
    startWithSingleIep();
    expect(component.idIep).toBe(1);
    expect(component.overview?.nonAttribues).toBe(3);
    expect(component.canModify).toBeTrue();
  });

  it('exclut le titulaire actuel des cibles et exige une sélection en mode « Sélection »', () => {
    startWithSingleIep();
    component.openTransfer('c1');
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/1/centres`).flush({ content: [], totalElements: 0 });
    expect(component.cibles.map((c) => c.login)).toEqual(['c2']);
    expect(component.canPreview).toBeFalse();
    component.cible = 'c2';
    expect(component.canPreview).toBeTrue();
    component.mode = 'selection';
    component.onModeChange();
    expect(component.canPreview).toBeFalse();
    component.toggleCentre(42, true);
    expect(component.canPreview).toBeTrue();
  });

  it('envoie l’aperçu puis le transfert avec les centres sélectionnés et recharge la vue', () => {
    startWithSingleIep();
    component.openTransfer('');
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/1/centres`).flush({ content: [], totalElements: 0 });
    component.cible = 'c2';
    component.mode = 'selection';
    component.toggleCentre(7, true);
    component.commentaire = '  remplacement  ';

    component.preview();
    const apercu = http.expectOne(`${API}/api/portefeuilles/apercu`);
    expect(apercu.request.body).toEqual({
      idIep: 1, source: null, cible: 'c2', centreIds: [7], desactiverSource: false, commentaire: 'remplacement',
    });
    apercu.flush({ nbCentres: 1, centresParType: { Alpha: 1 }, nbSaisies: 0, centresRestantsSource: 2 });
    expect(component.apercu?.nbCentres).toBe(1);

    component.confirmTransfer();
    http.expectOne(`${API}/api/portefeuilles/transfert`).flush({ nbCentres: 1, centresParType: { Alpha: 1 }, nbSaisies: 0, centresRestantsSource: 2 });
    expect(component.successMessage).toContain('1 centre(s)');
    expect(component.source).toBeNull();
    http.expectOne(`${API}/api/portefeuilles/1`).flush(overview);
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/journal`).flush({ content: [], totalElements: 0 });
  });

  it('affiche le message d’erreur du serveur et invalide l’aperçu en cas de refus', () => {
    startWithSingleIep();
    component.openTransfer('c1');
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/1/centres`).flush({ content: [], totalElements: 0 });
    component.cible = 'c2';
    component.apercu = { nbCentres: 5, centresParType: {}, nbSaisies: 0, centresRestantsSource: 0 };
    component.confirmTransfer();
    http.expectOne(`${API}/api/portefeuilles/transfert`).flush(
      { message: 'Centres déjà transférés' },
      { status: 400, statusText: 'Bad Request' },
    );
    expect(component.errorMessage).toContain('Centres déjà transférés');
    expect(component.apercu).toBeNull();
  });

  it('lecture seule sans permission MODIFIER : ni aperçu ni désactivation', () => {
    permissions = ['ADMIN_PORTEFEUILLES:LIRE'];
    startWithSingleIep();
    expect(component.canModify).toBeFalse();
    expect(component.canDeactivate).toBeFalse();
    component.openTransfer('c1');
    http.expectOne((r) => r.url === `${API}/api/portefeuilles/1/centres`).flush({ content: [], totalElements: 0 });
    component.cible = 'c2';
    expect(component.canPreview).toBeFalse();
  });
});
