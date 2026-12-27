import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';

/** Classe posée sur un tableau trop large pour son conteneur : chaque ligne s'affiche en fiche. */
export const MENA_STACK_CLASS = 'mena-stack';
/** Attribut permettant d'exclure explicitement un tableau du mode fiche. */
export const MENA_NO_STACK_ATTR = 'data-mena-no-stack';

/**
 * Supprime le défilement horizontal des listes sans toucher aux composants métier.
 *
 * - Chaque cellule reçoit `data-label` = intitulé de sa colonne (lu dans le `thead`).
 * - Si le tableau ne tient pas dans la largeur disponible, la classe `mena-stack` est posée :
 *   le CSS global affiche alors chaque ligne comme une fiche lisible (libellé + valeur),
 *   avec les boutons d'action libellés en toutes lettres.
 *
 * La mesure retire puis repose la classe dans la même tâche (aucun rendu intermédiaire),
 * et tourne hors zone Angular pour ne pas déclencher de détection de changements.
 */
@Injectable({ providedIn: 'root' })
export class ResponsiveTablesService implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly zone = inject(NgZone);
  private observer: MutationObserver | null = null;
  private frame: number | null = null;
  private readonly onResize = () => this.schedule();

  start(): void {
    const win = this.document.defaultView;
    if (this.observer || !win || typeof MutationObserver === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      this.observer = new MutationObserver(() => this.schedule());
      this.observer.observe(this.document.body, { childList: true, subtree: true, characterData: true });
      win.addEventListener('resize', this.onResize, { passive: true });
      this.schedule();
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.document.defaultView?.removeEventListener('resize', this.onResize);
    if (this.frame != null) cancelAnimationFrame(this.frame);
  }

  private schedule(): void {
    if (this.frame != null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.refreshAll();
    });
  }

  private refreshAll(): void {
    const tables = this.document.querySelectorAll<HTMLTableElement>('table');
    tables.forEach((table) => {
      if (!this.isEligible(table)) return;
      this.applyLabels(table);
      this.applyFit(table);
    });
  }

  /** Listes de données uniquement : présence d'un en-tête, hors tableaux « fiche détail » clé/valeur. */
  private isEligible(table: HTMLTableElement): boolean {
    if (table.hasAttribute(MENA_NO_STACK_ATTR)) return false;
    if (!table.tHead || !table.tHead.rows.length) return false;
    if (table.closest('.mena-centre-detail-panel')) return false;
    return table.offsetParent !== null;
  }

  private applyLabels(table: HTMLTableElement): void {
    const labels = this.columnLabels(table.tHead as HTMLTableSectionElement);
    for (const body of Array.from(table.tBodies)) {
      for (const row of Array.from(body.rows)) {
        let col = 0;
        for (const cell of Array.from(row.cells)) {
          const span = Math.max(1, cell.colSpan || 1);
          // Une cellule fusionnée sur toute la ligne (message « aucune donnée ») n'a pas de libellé.
          const label = span >= labels.length ? '' : labels[col] ?? '';
          if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label);
          col += span;
        }
      }
    }
  }

  /** Intitulé par colonne, en combinant les lignes d'en-tête (colspan / rowspan). */
  private columnLabels(thead: HTMLTableSectionElement): string[] {
    const grid: string[][] = [];
    Array.from(thead.rows).forEach((row, r) => {
      grid[r] = grid[r] ?? [];
      let c = 0;
      for (const cell of Array.from(row.cells)) {
        while (grid[r][c] !== undefined) c++;
        const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
        const colSpan = Math.max(1, cell.colSpan || 1);
        const rowSpan = Math.max(1, cell.rowSpan || 1);
        for (let dr = 0; dr < rowSpan; dr++) {
          grid[r + dr] = grid[r + dr] ?? [];
          for (let dc = 0; dc < colSpan; dc++) grid[r + dr][c + dc] = text;
        }
        c += colSpan;
      }
    });
    const width = Math.max(0, ...grid.map((g) => g.length));
    const labels: string[] = [];
    for (let c = 0; c < width; c++) {
      const parts: string[] = [];
      for (const row of grid) {
        const text = row[c];
        if (text && parts[parts.length - 1] !== text) parts.push(text);
      }
      labels.push(parts.join(' — '));
    }
    return labels;
  }

  private applyFit(table: HTMLTableElement): void {
    const container = (table.closest('.table-responsive') as HTMLElement | null) ?? table.parentElement;
    if (!container) return;
    const wasStacked = table.classList.contains(MENA_STACK_CLASS);
    if (wasStacked) table.classList.remove(MENA_STACK_CLASS);
    const available = container.clientWidth;
    const needed = container.classList.contains('table-responsive') ? container.scrollWidth : table.offsetWidth;
    const overflow = available > 0 && needed > available + 1;
    if (overflow) table.classList.add(MENA_STACK_CLASS);
  }
}
