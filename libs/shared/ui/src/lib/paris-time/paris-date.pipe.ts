import { LOCALE_ID, Pipe, PipeTransform, inject } from '@angular/core';
import { DateInput, formatParis } from './paris-time';

/**
 * `{{ value | parisDate: 'yyyy-MM-dd HH:mm' }}` — the template side of the
 * Europe/Paris display gate (`paris-time.ts`). Same patterns, named formats and
 * empty-value behaviour as Angular's `date` pipe, without a timezone argument:
 * the zone is always Europe/Paris, read from the IANA database.
 */
@Pipe({ name: 'parisDate', pure: true })
export class ParisDatePipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);

  transform(value: DateInput, format = 'mediumDate'): string | null {
    return formatParis(value, format, this.locale);
  }
}
