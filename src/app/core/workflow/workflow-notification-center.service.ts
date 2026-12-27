import { HttpClient } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { API_BASE_URL } from '@core/tokens/api-base-url.token';
import type { AuthSession } from '@core/models/auth.models';
import { TokenStorageService } from '@services/token-storage.service';
import { BehaviorSubject, Observable, catchError, map, of } from 'rxjs';
import { workflowPendingValidateQueryParams, workflowReturnCorrectQueryParams } from './workflow-deep-link.util';
import {
  listPathForWorkflowReturn,
  workflowReturnItemLabel,
  workflowReturnItemTitle,
  type WorkflowReturnAlert,
  type WorkflowReturnAlertItem,
} from './workflow-return-alert.util';

/** `info` : fiche renvoyée au conseiller, affichée pour suivi, hors badge. */
export type WorkflowNotificationKind = 'return' | 'pending' | 'info';

export type WorkflowNotificationEntry = {
  kind: WorkflowNotificationKind;
  title: string;
  subtitle: string;
  listPath: string;
  queryParams: Record<string, string>;
  notifKey: string | null;
  lu: boolean;
};

export type WorkflowNotificationSnapshot = {
  /** Fiches encore à traiter (à valider + à corriger) : valeur du badge de la cloche. */
  total: number;
  /** Alertes jamais consultées : mises en évidence à l'ouverture de la cloche. */
  unread: number;
  returns: WorkflowReturnAlert;
  pending: WorkflowReturnAlert;
  entries: WorkflowNotificationEntry[];
};

const EMPTY_ALERT: WorkflowReturnAlert = { total: 0, items: [] };

const VALIDATOR_ROLES = new Set([
  'COORDONNATEUR',
  'IEPP',
  'SUPERVISEUR',
  'SUPERVISEUR_AENF',
  'DIRECTEUR',
]);

const ADMIN_ONLY_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'SUPER_ROOT']);

type DashboardAlerts = {
  workflowReturns?: WorkflowReturnAlert;
  workflowPending?: WorkflowReturnAlert;
};

@Injectable({ providedIn: 'root' })
export class WorkflowNotificationCenterService {
  private readonly snapshot$ = new BehaviorSubject<WorkflowNotificationSnapshot>(emptySnapshot());

  constructor(
    private readonly http: HttpClient,
    private readonly tokens: TokenStorageService,
    @Inject(API_BASE_URL) private readonly apiBaseUrl: string,
  ) {}

  observe(): Observable<WorkflowNotificationSnapshot> {
    return this.snapshot$.asObservable();
  }

  refresh(): void {
    this.fetchSnapshot().subscribe((snap) => this.snapshot$.next(snap));
  }

  /**
   * Ouverture de la cloche : recharge les alertes, signale celles qui étaient nouvelles (pour les mettre en
   * évidence tant que le menu est ouvert), puis les enregistre « lues » en base. Le badge, lui, compte les
   * fiches encore à traiter : il ne baisse qu'au traitement (validation, correction).
   * Un échec réseau est ignoré : les alertes restent « non lues » côté serveur.
   */
  openAndMarkRead(onNewKeys: (keys: Set<string>) => void): void {
    this.fetchSnapshot().subscribe((snap) => {
      const keys = snap.entries.filter((e) => !e.lu && e.notifKey).map((e) => e.notifKey as string);
      onNewKeys(new Set(keys));
      this.snapshot$.next(snap);
      if (keys.length === 0) {
        return;
      }
      this.http
        .post(`${this.apiBaseUrl}/api/saisie-workflows/notifications/lues`, { keys })
        .pipe(catchError(() => of(null)))
        .subscribe((res) => {
          if (res === null) {
            return;
          }
          const read = new Set(keys);
          const entries = this.snapshot$.value.entries.map((e) =>
            e.notifKey && read.has(e.notifKey) ? { ...e, lu: true } : e,
          );
          this.snapshot$.next({
            ...this.snapshot$.value,
            entries,
            unread: entries.filter((e) => !e.lu).length,
          });
        });
    });
  }

  /** Alimente la cloche sans second appel HTTP (ex. après chargement du TDB). */
  applyFromDashboard(body: DashboardAlerts): void {
    this.snapshot$.next(this.buildSnapshot(body));
  }

  canReceiveWorkflowNotifications(session: AuthSession | null): boolean {
    if (!session?.roles?.length) {
      return false;
    }
    const roles = session.roles;
    const conseillerOnly =
      roles.includes('CONSEILLER') && !roles.some((r) => VALIDATOR_ROLES.has(r) || ADMIN_ONLY_ROLES.has(r));
    if (conseillerOnly) {
      return true;
    }
    return roles.some((r) => VALIDATOR_ROLES.has(r));
  }

  private fetchSnapshot(): Observable<WorkflowNotificationSnapshot> {
    if (!this.tokens.getAccessToken()) {
      return of(emptySnapshot());
    }
    return this.http.get<DashboardAlerts>(`${this.apiBaseUrl}/api/admin/dashboard`).pipe(
      map((body) => this.buildSnapshot(body)),
      catchError(() => of(emptySnapshot())),
    );
  }

  private buildSnapshot(body: DashboardAlerts): WorkflowNotificationSnapshot {
    const returns = normalizeAlert(body.workflowReturns);
    const pending = normalizeAlert(body.workflowPending);
    const entries: WorkflowNotificationEntry[] = [];

    for (const item of returns.items) {
      entries.push(toEntry(item));
    }
    for (const item of pending.items) {
      const params = workflowPendingValidateQueryParams(item);
      entries.push({
        kind: 'pending',
        title: workflowReturnItemTitle(item),
        subtitle: `${workflowReturnItemLabel(item)} · à valider`,
        listPath: listPathForWorkflowReturn(item.resourcePath),
        queryParams: params,
        notifKey: item.notifKey ?? null,
        lu: item.lu === true,
      });
    }

    // Actions à faire d'abord (les informations en dernier), puis non lues, puis ordre alphabétique.
    entries.sort(
      (a, b) =>
        Number(a.kind === 'info') - Number(b.kind === 'info') ||
        Number(a.lu) - Number(b.lu) ||
        a.title.localeCompare(b.title, 'fr'),
    );

    return {
      // Badge : fiches à valider + fiches à corriger soi-même (les retours informatifs sont exclus côté API).
      total: returns.total + pending.total,
      unread: (returns.nonLus ?? returns.total) + (pending.nonLus ?? pending.total),
      returns,
      pending,
      entries: entries.slice(0, 12),
    };
  }
}

function toEntry(item: WorkflowReturnAlertItem): WorkflowNotificationEntry {
  const decide = item.decidePar?.trim();
  const module = workflowReturnItemLabel(item);
  const informatif = item.informatif === true;
  const owner = item.proprietaire?.trim();
  const subtitle = informatif
    ? `${module} · Renvoyé au conseiller${owner ? ` ${owner}` : ''}${decide ? ` par ${decide}` : ''}`
    : decide
      ? `${module} · renvoyé par ${decide}`
      : `${module} · renvoyé pour correction`;
  return {
    kind: informatif ? 'info' : 'return',
    title: workflowReturnItemTitle(item),
    subtitle,
    listPath: listPathForWorkflowReturn(item.resourcePath),
    queryParams: workflowReturnCorrectQueryParams(item),
    notifKey: item.notifKey ?? null,
    lu: item.lu === true,
  };
}

function normalizeAlert(raw: WorkflowReturnAlert | undefined): WorkflowReturnAlert {
  if (!raw) {
    return EMPTY_ALERT;
  }
  const items = raw.items ?? [];
  return {
    total: raw.total ?? items.filter((i) => i.informatif !== true).length,
    nonLus: raw.nonLus,
    informatifs: raw.informatifs ?? items.filter((i) => i.informatif === true).length,
    items,
  };
}

function emptySnapshot(): WorkflowNotificationSnapshot {
  return {
    total: 0,
    unread: 0,
    returns: EMPTY_ALERT,
    pending: EMPTY_ALERT,
    entries: [],
  };
}