import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { canAccessSuiviConseiller } from '@core/rbac/menu-rbac.util';
import { AuthService } from '@services/auth.service';

/** Garde « Suivi conseiller » : même règle que le lien du menu ({@link canAccessSuiviConseiller}). */
export const suiviConseillerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (canAccessSuiviConseiller(auth)) {
    return true;
  }
  return inject(Router).createUrlTree(['/profil'], { queryParams: { accessDenied: '1' } });
};
