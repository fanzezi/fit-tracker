import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { localDate } from '../mood.models';
import { MoodService } from '../mood.service';
import { MoodPrompt } from './mood-prompt';

describe('MoodPrompt', () => {
  async function render() {
    const mood = {
      save: vi.fn().mockResolvedValue({}),
      dismissPromptForToday: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [MoodPrompt],
      providers: [{ provide: MoodService, useValue: mood }],
    });
    const fixture = TestBed.createComponent(MoodPrompt);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(text))!;
    return { fixture, mood, el, button };
  }

  it('can only save after picking a face', async () => {
    const { button } = await render();
    expect(button('Save').disabled).toBe(true);
  });

  it("saves today's mood with an optional note", async () => {
    const { fixture, mood, el, button } = await render();

    button('Good').click();
    await fixture.whenStable();
    const note = el.querySelector('textarea')!;
    note.value = '  Slept well  ';
    note.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button('Save').click();
    await fixture.whenStable();

    expect(mood.save).toHaveBeenCalledWith(localDate(), 4, 'Slept well');
  });

  it('"Not now" hides it for today', async () => {
    const { fixture, mood, button } = await render();
    button('Not now').click();
    await fixture.whenStable();
    expect(mood.dismissPromptForToday).toHaveBeenCalled();
  });
});
