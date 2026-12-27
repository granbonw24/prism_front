/**
 * Pagination côté navigateur d'une liste déjà chargée (filtrée localement).
 * La page affichée est bornée au nombre de pages disponible (un filtre plus restrictif ne laisse pas une page vide),
 * sans modifier l'état pendant le rendu.
 */
export class ClientPager {
  page = 0;

  constructor(public size = 20) {}

  effectivePage(total: number): number {
    const last = Math.max(0, Math.ceil(total / Math.max(1, this.size)) - 1);
    return Math.min(Math.max(0, this.page), last);
  }

  slice<T>(rows: readonly T[]): T[] {
    const start = this.effectivePage(rows.length) * this.size;
    return rows.slice(start, start + this.size);
  }

  setSize(size: number): void {
    this.size = size;
    this.page = 0;
  }
}
