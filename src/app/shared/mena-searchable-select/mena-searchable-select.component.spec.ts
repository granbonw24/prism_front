import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { MenaSearchableSelectComponent, menaSearchKey } from './mena-searchable-select.component';
import { MenaSelectOption } from './mena-select-options.util';

describe('MenaSearchableSelectComponent', () => {
  let fixture: ComponentFixture<MenaSearchableSelectComponent>;
  let comp: MenaSearchableSelectComponent;

  const options = (n: number): MenaSelectOption[] =>
    Array.from({ length: n }, (_, i) => ({ value: i + 1, label: `Option ${i + 1}` }));

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MenaSearchableSelectComponent] });
    fixture = TestBed.createComponent(MenaSearchableSelectComponent);
    comp = fixture.componentInstance;
  });

  it('ignore les accents et la casse', () => {
    expect(menaSearchKey('Angré')).toBe('angre');
    comp.options = [
      { value: 1, label: 'Angré' },
      { value: 2, label: 'Cocody' },
    ];
    fixture.detectChanges();
    comp.onInputInput('ANGRE');
    expect(comp.filteredOptions.map((o) => o.value)).toEqual([1]);
  });

  it('plafonne le nombre d’options rendues et indique le reste', () => {
    comp.options = options(250);
    comp.maxRendered = 100;
    fixture.detectChanges();
    comp.onInputFocus();
    expect(comp.filteredOptions.length).toBe(100);
    expect(comp.hiddenCount).toBe(150);
    fixture.detectChanges();
    const items = fixture.nativeElement.querySelectorAll('.mena-searchable-select__item:not(.mena-searchable-select__item--null)');
    expect(items.length).toBe(100);
    expect(fixture.nativeElement.querySelector('.mena-searchable-select__more')?.textContent).toContain('150');
  });

  it('interroge le serveur en mode recherche distante et relance à la réouverture', fakeAsync(() => {
    const calls: string[] = [];
    comp.remoteSearch = (q: string) => {
      calls.push(q);
      return of([{ value: 42, label: `Centre ${q || 'tous'}` }]);
    };
    comp.options = [];
    fixture.detectChanges();

    comp.onInputFocus();
    tick(300);
    expect(calls).toEqual(['']);
    expect(comp.filteredOptions.map((o) => o.value)).toEqual([42]);

    comp.onInputInput('koum');
    tick(300);
    expect(calls).toEqual(['', 'koum']);
    expect(comp.filteredOptions[0].label).toBe('Centre koum');

    // Sélection puis réouverture : nouvelle requête même si le texte est identique.
    comp.selectOption(comp.filteredOptions[0], new MouseEvent('mousedown'));
    expect(comp.value).toBe(42);
    expect(comp.query).toBe('Centre koum');
    comp.onInputFocus();
    tick(300);
    expect(calls.length).toBe(3);
  }));

  it('affiche le libellé fourni pour une valeur absente des options', () => {
    comp.options = [];
    comp.selectedLabel = 'Centre présélectionné';
    fixture.detectChanges();
    comp.writeValue(7);
    expect(comp.query).toBe('Centre présélectionné');
  });
});
