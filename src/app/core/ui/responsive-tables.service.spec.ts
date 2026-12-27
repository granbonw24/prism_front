import { TestBed } from '@angular/core/testing';
import { MENA_STACK_CLASS, ResponsiveTablesService } from './responsive-tables.service';

describe('ResponsiveTablesService', () => {
  let host: HTMLDivElement;
  let service: ResponsiveTablesService;

  function mount(width: string, cols: number): HTMLTableElement {
    host.innerHTML = `
      <div class="table-responsive" style="width:${width};overflow-x:auto">
        <table class="table mena-table">
          <thead><tr>${Array.from({ length: cols }, (_, i) => `<th>Colonne ${i + 1}</th>`).join('')}</tr></thead>
          <tbody>
            <tr>${Array.from({ length: cols }, (_, i) => `<td style="white-space:nowrap">Valeur longue numéro ${i + 1}</td>`).join('')}</tr>
            <tr><td colspan="${cols}">Aucune donnée</td></tr>
          </tbody>
        </table>
      </div>`;
    return host.querySelector('table') as HTMLTableElement;
  }

  function refresh(): void {
    (service as unknown as { refreshAll(): void }).refreshAll();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ResponsiveTablesService);
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => host.remove());

  it('pose le libellé de colonne sur chaque cellule, sans libellé pour une cellule fusionnée', () => {
    const table = mount('2000px', 3);
    refresh();
    const cells = table.querySelectorAll('tbody tr:first-child td');
    expect(cells[0].getAttribute('data-label')).toBe('Colonne 1');
    expect(cells[2].getAttribute('data-label')).toBe('Colonne 3');
    expect(table.querySelector('td[colspan]')?.getAttribute('data-label')).toBe('');
  });

  it('garde le mode tableau quand la liste tient dans la largeur', () => {
    const table = mount('2000px', 3);
    refresh();
    expect(table.classList.contains(MENA_STACK_CLASS)).toBeFalse();
  });

  it('passe en mode fiche quand la liste est plus large que son conteneur, et en sort si la place revient', () => {
    const table = mount('300px', 12);
    refresh();
    expect(table.classList.contains(MENA_STACK_CLASS)).toBeTrue();

    (table.parentElement as HTMLElement).style.width = '6000px';
    refresh();
    expect(table.classList.contains(MENA_STACK_CLASS)).toBeFalse();
  });

  it('ignore un tableau explicitement exclu', () => {
    const table = mount('300px', 12);
    table.setAttribute('data-mena-no-stack', '');
    refresh();
    expect(table.classList.contains(MENA_STACK_CLASS)).toBeFalse();
  });
});
