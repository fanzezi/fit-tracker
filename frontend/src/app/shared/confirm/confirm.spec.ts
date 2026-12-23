import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';
import { ConfirmService } from './confirm.service';

/** Like the shell: the dialog is there while a question waits. */
@Component({
  imports: [ConfirmDialog],
  template: `@if (confirm.current()) {
    <app-confirm-dialog />
  }`,
})
class Host {
  protected readonly confirm = inject(ConfirmService);
}

describe('ConfirmDialog', () => {
  beforeEach(() => {
    // The test DOM has no <dialog> methods (browsers do): stand-ins that behave the same.
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    proto.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  async function ask(options: Parameters<ConfirmService['ask']>[0]) {
    const fixture = TestBed.createComponent(Host);
    const confirm = TestBed.inject(ConfirmService);
    const answer = confirm.ask(options);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) => [...el.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => b.textContent?.trim() === text)!;
    return { fixture, el, answer, button, confirm };
  }

  it('asks with your words and answers yes', async () => {
    const { el, answer, button, fixture } = await ask({ icon: 'activity', title: 'Go for 11 workouts?', message: 'No changing your mind!', confirmLabel: "Let's go!", cancelLabel: 'Not yet' });

    const dialog = el.querySelector('dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(el.querySelector('#confirm-title')?.textContent).toBe('Go for 11 workouts?');
    expect(el.querySelector('#confirm-message')?.textContent).toBe('No changing your mind!');
    expect(el.querySelectorAll('.icon app-icon path').length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(button("Let's go!"));

    button("Let's go!").click();
    expect(await answer).toBe(true);
    await fixture.whenStable();
    expect(el.querySelector('dialog')).toBeNull();
  });

  it('answers no with the other button, Esc or a click outside, and starts on "no" when dangerous', async () => {
    const first = await ask({ title: 'Delete it?', confirmLabel: 'Delete', tone: 'danger' });
    expect(first.el.querySelector('dialog')?.classList).toContain('danger');
    expect(document.activeElement).toBe(first.button('Cancel'));
    first.button('Cancel').click();
    expect(await first.answer).toBe(false);

    TestBed.resetTestingModule();
    const esc = await ask({ title: 'Sure?' });
    esc.el.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(await esc.answer).toBe(false);

    TestBed.resetTestingModule();
    const outside = await ask({ title: 'Sure?' });
    outside.el.querySelector('dialog')!.click();
    expect(await outside.answer).toBe(false);
  });

  it('tells something with just one button', async () => {
    const fixture = TestBed.createComponent(Host);
    const confirm = TestBed.inject(ConfirmService);
    let closed = false;
    void confirm.tell({ icon: 'alert', title: "Couldn't start the workout", message: 'Please try again.' }).then(() => (closed = true));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('dialog button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['OK']);
    expect(document.activeElement).toBe(buttons[0]);
    buttons[0].click();
    await fixture.whenStable();
    expect(closed).toBe(true);
  });

  it('a new question answers the open one with no', async () => {
    const { answer, confirm } = await ask({ title: 'First?' });
    const second = confirm.ask({ title: 'Second?' });
    expect(await answer).toBe(false);
    expect(confirm.current()?.title).toBe('Second?');
    confirm.current()!.resolve(true);
    expect(await second).toBe(true);
  });
});
