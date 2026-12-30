import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DecimalInput, parseDecimal } from './decimal-input';

describe('parseDecimal', () => {
  it.each([
    ['21,22', 21.22], ['21.22', 21.22], ['9,5', 9.5], ['4.3', 4.3], ['9,', 9], [',5', 0.5], [' 1 000 ', 1000], ['', null],
    ['1,2,3', NaN], ['5 km', NaN], ['-3', NaN], [',', NaN],
  ])('reads "%s" as %s', (text, value) => expect(parseDecimal(text)).toBe(value));

  it('can take commas between thousands', () => {
    expect(parseDecimal('10,000', true)).toBe(10000);
    expect(parseDecimal('12,5', true)).toBe(12.5);
    expect(parseDecimal('10,000')).toBe(10);
  });
});

@Component({
  imports: [ReactiveFormsModule, DecimalInput],
  template: `<input id="a" appDecimal [formControl]="control" /><input id="b" appDecimal [(decimal)]="value" />`,
})
class Host {
  control = new FormControl<number | null>(5);
  value = signal<number | null>(null);
}

describe('DecimalInput', () => {
  it('gives the number to a form or a signal, and leaves the text alone while typing', async () => {
    TestBed.configureTestingModule({ imports: [Host] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [a, b] = fixture.nativeElement.querySelectorAll('input') as HTMLInputElement[];
    expect(a.value).toBe('5');
    for (const [text, value] of [['9', 9], ['9,', 9], ['9,5', 9.5]] as const) {
      for (const input of [a, b]) {
        input.value = text;
        input.dispatchEvent(new Event('input'));
      }
      await fixture.whenStable();
      expect([fixture.componentInstance.control.value, fixture.componentInstance.value()]).toEqual([value, value]);
      expect([a.value, b.value]).toEqual([text, text]);
    }

    a.dispatchEvent(new Event('blur'));
    expect(a.value).toBe('9.5');

    fixture.componentInstance.control.setValue(7.5);
    fixture.componentInstance.value.set(null);
    await fixture.whenStable();
    expect([a.value, b.value]).toEqual(['7.5', '']);
  });
});
