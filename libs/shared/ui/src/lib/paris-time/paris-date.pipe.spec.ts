import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ParisDatePipe } from './paris-date.pipe';

@Component({
  selector: 'erbu-paris-date-host',
  imports: [ParisDatePipe],
  template: `<span id="ts">{{ at() | parisDate: 'yyyy-MM-dd HH:mm' }}</span>
    <span id="day">{{ civil() | parisDate }}</span>
    <span id="empty">[{{ missing() | parisDate: 'HH:mm' }}]</span>`,
})
class HostComponent {
  readonly at = signal<string | null>('2026-10-05T22:30:00Z');
  readonly civil = signal('2026-10-05');
  readonly missing = signal<string | null>(null);
}

function text(fixture: { nativeElement: HTMLElement }, id: string): string {
  return (
    fixture.nativeElement.querySelector(`#${id}`)?.textContent?.trim() ?? ''
  );
}

describe('ParisDatePipe in a template', () => {
  it('renders an UTC instant near midnight on the Paris day, a civil date as written, empty as empty', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    expect(text(fixture, 'ts')).toBe('2026-10-06 00:30');
    expect(text(fixture, 'day')).toBe('Oct 5, 2026');
    expect(text(fixture, 'empty')).toBe('[]');
  });

  it('follows the summer-time change of Paris, not the browser one', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.at.set('2026-10-25T01:30:00Z');
    fixture.detectChanges();
    expect(text(fixture, 'ts')).toBe('2026-10-25 02:30');
    fixture.componentInstance.at.set('2026-03-29T01:00:00Z');
    fixture.detectChanges();
    expect(text(fixture, 'ts')).toBe('2026-03-29 03:00');
  });
});
