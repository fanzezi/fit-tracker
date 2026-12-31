import { Directive, ElementRef, effect, forwardRef, inject, input, model } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { formatClock } from './format';

/**
 * A typed number, with a comma or a point: "21,22" and "21.22" are the same. Null when empty, NaN when it isn't a
 * number. With `thousands`, commas between groups of three are separators: "10,000" is ten thousand.
 */
export function parseDecimal(text: string, thousands = false): number | null {
  const typed = text.replace(/\s/g, '');
  if (typed === '') return null;
  if (thousands && /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(typed)) return Number(typed.replaceAll(',', ''));
  return /^(\d+[.,]?\d*|[.,]\d+)$/.test(typed) ? Number(typed.replace(',', '.')) : NaN;
}

/** Typed minutes: "13:10" is 13 minutes and 10 seconds, and "13,5" or "13.5" is 13:30. */
export function parseMinutes(text: string): number | null {
  const [, minutes, seconds] = /^(\d+):([0-5]?\d?)$/.exec(text.replace(/\s/g, '')) ?? [];
  if (minutes === undefined) return parseDecimal(text);
  return Math.round((Number(minutes) + Number(seconds) / 60) * 10_000) / 10_000;
}

/** As a box shows it: no comma between thousands, as that would be read as a decimal. */
const clockText = (minutes: number): string => formatClock(minutes).replaceAll(',', '');

/**
 * For number boxes: <input type="text" inputmode="decimal" appDecimal>. Not type="number": there the browser's
 * language decides whether a comma is allowed, and many phones only have a comma on the number keyboard.
 * Works with formControlName, or with [(decimal)] on a signal.
 */
@Directive({
  selector: 'input[appDecimal]',
  host: { autocomplete: 'off', '(input)': 'onInput()', '(blur)': 'onBlur()' },
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DecimalInput), multi: true }],
})
export class DecimalInput implements ControlValueAccessor {
  readonly decimal = model<number | null>();
  readonly thousands = input(false);
  /** For minutes: takes and shows minutes and seconds, "13:10". */
  readonly clock = input(false);

  private readonly box = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  /** What is typed now. The text is left alone while it still means this, so "9," isn't cut to "9" halfway. */
  private typed: number | null = null;
  private onChange: (value: number | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    effect(() => {
      const value = this.decimal();
      if (value !== undefined && !Object.is(value, this.typed)) this.writeValue(value);
    });
  }

  protected onInput(): void {
    const text = this.box.value;
    this.typed = this.clock() ? parseMinutes(text) : parseDecimal(text, this.thousands());
    this.decimal.set(this.typed);
    this.onChange(this.typed);
  }

  /** Done typing: show the number like everywhere else in the app ("9,5" → "9.5"). What isn't a number stays. */
  protected onBlur(): void {
    if (!Number.isNaN(this.typed)) this.writeValue(this.typed);
    this.onTouched();
  }

  writeValue(value: number | null): void {
    this.typed = value ?? null;
    this.box.value = value == null ? '' : this.clock() && !Number.isNaN(value) ? clockText(value) : String(value);
  }

  registerOnChange(fn: (value: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.box.disabled = disabled;
  }
}
