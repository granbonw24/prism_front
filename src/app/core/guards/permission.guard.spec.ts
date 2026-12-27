import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { MENU_FEATURES } from '@core/config/menu-rbac.config';
import { withMenuPermission } from '@core/routing/route-permissions';
import { AuthService } from '@services/auth.service';
import { permissionGuard } from './permission.guard';

describe('permissionGuard', () => {
  let permissions: string[];

  const authStub = {
    get currentSession() {
      return { roles: ['COORDONNATEUR'] };
    },
    hasPermission: (p: string) => permissions.includes(p),
    hasAnyPermission: (ps: string[]) => ps.some((p) => permissions.includes(p)),
  };

  function run(action?: 'LIRE' | 'CREER' | 'MODIFIER'): boolean | UrlTree {
    const route = withMenuPermission({ path: 'centres/alpha/nouveau' }, MENU_FEATURES.CENTRES_ALPHA, action);
    const snapshot = { data: route.data, routeConfig: route } as unknown as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => permissionGuard(snapshot, {} as never)) as boolean | UrlTree;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: authStub },
        { provide: Router, useValue: { createUrlTree: () => new UrlTree() } },
      ],
    });
  });

  it('autorise la consultation avec LIRE', () => {
    permissions = ['CENTRES_ALPHA:LIRE'];
    expect(run()).toBeTrue();
  });

  it('refuse la page de création sans CREER', () => {
    permissions = ['CENTRES_ALPHA:LIRE'];
    expect(run('CREER')).toBeInstanceOf(UrlTree);
  });

  it('autorise la page de création avec CREER', () => {
    permissions = ['CENTRES_ALPHA:LIRE', 'CENTRES_ALPHA:CREER'];
    expect(run('CREER')).toBeTrue();
  });
});
