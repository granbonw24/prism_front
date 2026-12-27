import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';

/**
 * Barre de pagination serveur réutilisable (page 0-based) : lignes par page, Précédent / Suivant, total.
 * Même présentation que la liste des utilisateurs ({@code .mena-list-pagination}).
 */
@Component({
  selector: 'app-mena-pagination',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div
      *ngIf="totalElements > 0"
      class="d-flex flex-wrap align-items-center justify-content-between mt-2 px-2 py-2 bg-light border rounded small mena-list-pagination"
    >
      <div class="d-flex flex-wrap align-items-center mb-1 mb-md-0" *ngIf="sizeOptions.length > 1">
        <span class="text-muted mr-2">Lignes par page</span>
        <select
          class="form-control form-control-sm d-inline-block mena-pagination-size"
          style="width: 4.75rem"
          [ngModel]="size"
          (ngModelChange)="sizeChange.emit($event)"
          [disabled]="disabled"
        >
          <option *ngFor="let s of sizeOptions" [ngValue]="s">{{ s }}</option>
        </select>
      </div>
      <div class="d-flex flex-wrap align-items-center mb-1 mb-md-0">
        <button type="button" class="btn btn-sm btn-outline-secondary mena-pagination-prev"
          (click)="go(page - 1)" [disabled]="disabled || page <= 0">Précédent</button>
        <span class="mx-2 text-muted mena-pagination-label">Page {{ page + 1 }} / {{ totalPages }}</span>
        <button type="button" class="btn btn-sm btn-outline-secondary mena-pagination-next"
          (click)="go(page + 1)" [disabled]="disabled || page + 1 >= totalPages">Suivant</button>
      </div>
      <div class="text-muted">{{ totalElements }} {{ unitLabel }} au total</div>
    </div>
  `,
})
export class MenaPaginationComponent {
  /** Page courante (0-based). */
  @Input() page = 0;
  @Input() size = 10;
  @Input() totalElements = 0;
  @Input() sizeOptions: number[] = [10, 20, 50, 100];
  @Input() unitLabel = 'résultat(s)';
  @Input() disabled = false;
  @Output() readonly pageChange = new EventEmitter<number>();
  @Output() readonly sizeChange = new EventEmitter<number>();

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalElements / Math.max(1, this.size)));
  }

  go(page: number): void {
    if (page >= 0 && page < this.totalPages && page !== this.page) {
      this.pageChange.emit(page);
    }
  }
}
