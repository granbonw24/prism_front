import { CommonModule } from '@angular/common';
import { Component, Input, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '@services/auth.service';
import { workflowReturnCorrectQueryParams } from '@core/workflow/workflow-deep-link.util';
import {
  formatReturnAlertDate,
  groupReturnAlertsByModule,
  summarizeReturnAlertsByLabel,
  workflowReturnItemTitle,
  type WorkflowReturnAlert,
} from '@core/workflow/workflow-return-alert.util';

@Component({
  selector: 'app-mena-workflow-returns-alert',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './mena-workflow-returns-alert.component.html',
  styleUrl: './mena-workflow-returns-alert.component.css',
})
export class MenaWorkflowReturnsAlertComponent {
  @Input({ required: true }) alert!: WorkflowReturnAlert;

  modalOpen = false;

  readonly formatReturnAlertDate = formatReturnAlertDate;
  readonly itemTitle = workflowReturnItemTitle;
  readonly correctQueryParams = workflowReturnCorrectQueryParams;

  private readonly auth = inject(AuthService);

  /**
   * Superviseur / superviseur AENF / directeur (sans rôle de saisie ou de coordination) : l'alerte liste
   * les fiches qu'il a lui-même renvoyées, en attente de correction par un autre acteur — libellés de suivi.
   */
  get followUpMode(): boolean {
    return (
      this.auth.hasAnyRole(['SUPERVISEUR', 'SUPERVISEUR_AENF', 'DIRECTEUR']) &&
      !this.auth.hasAnyRole(['CONSEILLER', 'COORDONNATEUR', 'IEPP'])
    );
  }

  /** Fiches à corriger par l'utilisateur lui-même. */
  get total(): number {
    return this.alert?.total ?? 0;
  }

  /** Fiches renvoyées au conseiller (coordonnateur) : information seulement. */
  get infoCount(): number {
    return this.alert?.informatifs ?? (this.alert?.items ?? []).filter((i) => i.informatif === true).length;
  }

  /** Aucune fiche à corriger soi-même : seulement des fiches renvoyées au conseiller. */
  get infoOnly(): boolean {
    return this.total === 0 && this.infoCount > 0;
  }

  get hasReturns(): boolean {
    return this.total > 0 || this.infoCount > 0;
  }

  get groups() {
    return groupReturnAlertsByModule(this.alert?.items ?? []);
  }

  get summaryEntries() {
    const items = (this.alert?.items ?? []).filter((i) => (i.informatif === true) === this.infoOnly);
    return summarizeReturnAlertsByLabel(items);
  }

  openModal(): void {
    this.modalOpen = true;
  }

  closeModal(): void {
    this.modalOpen = false;
  }
}
