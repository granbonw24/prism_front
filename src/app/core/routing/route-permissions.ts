import { Route } from '@angular/router';
import { permissionGuard } from '@core/guards/permission.guard';
import type { MenuFeatureCode } from '@core/config/menu-rbac.config';

/**
 * Ajoute le garde RBAC menu sur une route feature : `LIRE` par défaut, `CREER` pour une page de création.
 */
export function withMenuPermission(
  route: Route,
  menuPermission: MenuFeatureCode,
  menuPermissionAction: 'LIRE' | 'CREER' | 'MODIFIER' = 'LIRE',
): Route {
  return {
    ...route,
    canActivate: [...(route.canActivate ?? []), permissionGuard],
    data: {
      ...(route.data ?? {}),
      menuPermission,
      menuPermissionAction,
    },
  };
}
