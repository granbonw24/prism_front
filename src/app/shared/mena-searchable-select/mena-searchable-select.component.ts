import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  forwardRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Observable, of, Subject, Subscription } from 'rxjs';
import { catchError, debounceTime, switchMap } from 'rxjs/operators';
import { MenaSelectOption } from './mena-select-options.util';

/** Nombre maximal d'options affichées dans la liste (les autres sont accessibles en précisant la recherche). */
export const MENA_SELECT_MAX_RENDERED = 100;

/** Minuscule sans accents, pour une recherche tolérante (« angre » trouve « Angré »). */
export function menaSearchKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

@Component({
  selector: 'app-mena-searchable-select',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './mena-searchable-select.component.html',
  styleUrl: './mena-searchable-select.component.css',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => MenaSearchableSelectComponent),
      multi: true,
    },
  ],
})
export class MenaSearchableSelectComponent implements ControlValueAccessor, OnInit, OnChanges, OnDestroy {
  @Input() options: MenaSelectOption[] = [];
  @Input() searchable = true;
  @Input() allowNull = true;
  @Input() nullLabel = '—';
  @Input() placeholder = 'Rechercher…';
  @Input() disabled = false;
  @Input() loading = false;
  @Input() inputClass = 'form-control';
  /** Plafond d'options rendues (performance sur les grands référentiels). */
  @Input() maxRendered = MENA_SELECT_MAX_RENDERED;
  /**
   * Recherche côté serveur : appelée (avec délai) à l'ouverture et à chaque frappe ; remplace le filtrage local de
   * {@link options} pour les listes volumineuses (centres, promoteurs…).
   */
  @Input() remoteSearch?: (query: string) => Observable<MenaSelectOption[]>;
  /** Libellé de la valeur courante quand elle n'est pas dans les options chargées (mode serveur). */
  @Input() selectedLabel?: string | null;

  value: number | string | boolean | null = null;
  query = '';
  open = false;
  filteredOptions: MenaSelectOption[] = [];
  /** Nombre d'options correspondantes non affichées (au-delà de {@link maxRendered}). */
  hiddenCount = 0;
  remoteLoading = false;

  private remoteOptions: MenaSelectOption[] = [];
  private readonly knownLabels = new Map<string, string>();
  private readonly remoteQuery$ = new Subject<string>();
  private remoteSub?: Subscription;

  private onChange: (value: number | string | boolean | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor(private readonly host: ElementRef<HTMLElement>) {}

  ngOnInit(): void {
    if (this.remoteSearch) {
      this.remoteSub = this.remoteQuery$
        .pipe(
          // Pas de distinctUntilChanged : la réouverture doit relancer la recherche (le périmètre a pu changer).
          debounceTime(300),
          switchMap((q) => (this.remoteSearch ? this.remoteSearch(q) : of([])).pipe(catchError(() => of([])))),
        )
        .subscribe((opts) => {
          this.remoteOptions = opts ?? [];
          for (const o of this.remoteOptions) this.knownLabels.set(String(o.value), o.label);
          this.remoteLoading = false;
          this.refreshFilteredOptions();
        });
    }
    this.refreshFilteredOptions();
    this.syncQueryFromValue();
  }

  ngOnDestroy(): void {
    this.remoteSub?.unsubscribe();
  }

  /** Chargement en cours (référentiel local ou recherche serveur). */
  get busy(): boolean {
    return this.loading || this.remoteLoading;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['options']) {
      this.refreshFilteredOptions();
      if (!this.isActiveSearch()) {
        this.syncQueryFromValue();
      }
    }
    if (changes['selectedLabel'] && !this.isActiveSearch()) {
      this.syncQueryFromValue();
    }
    if (changes['loading'] && !changes['loading'].firstChange) {
      this.refreshFilteredOptions();
    }
  }

  writeValue(value: number | string | boolean | null): void {
    this.value = value === '' ? null : (value ?? null);
    this.syncQueryFromValue();
  }

  registerOnChange(fn: (value: number | string | boolean | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    if (isDisabled) {
      this.open = false;
    }
  }

  get isControlDisabled(): boolean {
    return this.disabled;
  }

  get displayPlaceholder(): string {
    if (this.loading) {
      return 'Chargement…';
    }
    if (this.searchable) {
      return this.placeholder;
    }
    return this.allowNull ? this.nullLabel : 'Sélectionner…';
  }

  onInputFocus(): void {
    if (this.disabled) {
      return;
    }
    this.open = true;
    if (this.searchable) {
      this.query = '';
      this.refreshFilteredOptions();
    }
    this.requestRemote();
  }

  onInputInput(raw: string): void {
    if (!this.searchable || this.isControlDisabled) {
      return;
    }
    this.query = raw;
    this.open = true;
    this.refreshFilteredOptions();
    this.requestRemote();
  }

  onInputBlur(): void {
    this.onTouched();
    setTimeout(() => {
      if (!this.open) {
        return;
      }
      this.open = false;
      this.syncQueryFromValue();
    }, 150);
  }

  selectOption(option: MenaSelectOption, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.applyValue(option.value);
    this.open = false;
    this.syncQueryFromValue();
  }

  clearSelection(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.allowNull || this.isControlDisabled) {
      return;
    }
    this.applyValue(null);
    this.query = '';
    this.refreshFilteredOptions();
    this.open = false;
  }

  togglePanel(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.disabled) {
      return;
    }
    this.open = !this.open;
    if (this.open) {
      this.refreshFilteredOptions();
      this.requestRemote();
    }
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentMouseDown(event: MouseEvent): void {
    if (!this.open) {
      return;
    }
    const target = event.target as Node | null;
    if (target && this.host.nativeElement.contains(target)) {
      return;
    }
    this.open = false;
    this.syncQueryFromValue();
  }

  isSelected(option: MenaSelectOption): boolean {
    return this.valuesEqual(option.value, this.value);
  }

  private requestRemote(): void {
    if (this.remoteSearch) {
      // « Chargement… » dès la frappe, pas seulement après le délai : pas de liste vide trompeuse.
      this.remoteLoading = true;
      this.remoteQuery$.next(this.query.trim());
    }
  }

  private applyValue(next: number | string | boolean | null): void {
    this.value = next;
    this.onChange(next);
    this.onTouched();
  }

  private syncQueryFromValue(): void {
    if (this.isActiveSearch()) {
      return;
    }
    if (this.value == null) {
      this.query = '';
      return;
    }
    const found = this.allOptions().find((o) => this.valuesEqual(o.value, this.value));
    this.query = found?.label ?? this.knownLabels.get(String(this.value)) ?? this.selectedLabel ?? String(this.value);
  }

  private isActiveSearch(): boolean {
    return this.searchable && this.open && this.query.trim() !== '';
  }

  private allOptions(): MenaSelectOption[] {
    return this.remoteSearch ? [...this.remoteOptions, ...(this.options ?? [])] : (this.options ?? []);
  }

  private refreshFilteredOptions(): void {
    const q = menaSearchKey(this.query.trim());
    // En mode serveur, le filtrage est fait par l'API.
    const base = this.remoteSearch ? this.remoteOptions : (this.options ?? []);
    const matching = !this.searchable || !q || this.remoteSearch ? base : base.filter((o) => menaSearchKey(o.label).includes(q));
    const max = Math.max(1, this.maxRendered);
    this.hiddenCount = Math.max(0, matching.length - max);
    this.filteredOptions = matching.length > max ? matching.slice(0, max) : matching;
  }

  private valuesEqual(a: unknown, b: unknown): boolean {
    if (a === b) {
      return true;
    }
    if (a == null && b == null) {
      return true;
    }
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na === nb) {
      return true;
    }
    return false;
  }
}
