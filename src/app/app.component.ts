import { Component, DestroyRef, HostListener, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs/operators';
import { ResponsiveTablesService } from './core/ui/responsive-tables.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  title = 'prism_front';

  /** Nouvelle version de l'application téléchargée par le service worker (PWA). */
  updateAvailable = false;
  /** Appareil hors connexion : les données ne peuvent pas être enregistrées. */
  offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  private readonly swUpdate = inject(SwUpdate, { optional: true });

  constructor() {
    // Listes larges : affichage en fiches plutôt que défilement horizontal.
    inject(ResponsiveTablesService).start();

    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(
          filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'),
          takeUntilDestroyed(inject(DestroyRef)),
        )
        .subscribe(() => (this.updateAvailable = true));
    }
  }

  @HostListener('window:online')
  onOnline(): void {
    this.offline = false;
  }

  @HostListener('window:offline')
  onOffline(): void {
    this.offline = true;
  }

  /** Recharge la page sur la nouvelle version (choix explicite de l'utilisateur : aucune saisie perdue à son insu). */
  applyUpdate(): void {
    document.location.reload();
  }

  dismissUpdate(): void {
    this.updateAvailable = false;
  }
}
