import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import {
  DriverManagementService,
  Invoice,
  PaginatedResult,
} from '../driver-management.service';
import { DriverInvoicesComponent } from './driver-invoices.component';

// DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001: the invoice dates of
// the driver file read on the Paris calendar whatever the operator's browser
// zone (run under TZ=Europe/Paris and TZ=America/Los_Angeles / Pacific/Auckland).
const INVOICE: Invoice = {
  id: 'inv-1',
  invoiceNumber: 'F-2026-0042',
  driverId: 'drv-1',
  amount: 100,
  taxAmount: 20,
  totalAmount: 120,
  currency: 'EUR',
  status: 'Paid',
  issuedAt: '2026-10-05T22:30:00Z', // 00:30 on 6 Oct in Paris (summer time), still 5 Oct in Los Angeles
  dueAt: '2026-11-04T23:30:00Z', // 00:30 on 5 Nov in Paris (winter time)
  paidAt: '2026-10-25T23:15:00Z', // 00:15 on 26 Oct in Paris, the night after summer time ends
  periodStart: '2026-10-01', // civil dates: shown as written in every zone
  periodEnd: '2026-10-31',
};

function render(invoice: Invoice): string[] {
  const page: PaginatedResult<Invoice> = {
    items: [invoice],
    totalCount: 1,
    page: 1,
    pageSize: 20,
    totalPages: 1,
  };
  TestBed.configureTestingModule({
    imports: [DriverInvoicesComponent],
    providers: [
      {
        provide: DriverManagementService,
        useValue: { getInvoices: () => of(page) },
      },
    ],
  });
  const fixture = TestBed.createComponent(DriverInvoicesComponent);
  fixture.componentRef.setInput('driverId', 'drv-1');
  fixture.detectChanges();
  const row = (fixture.nativeElement as HTMLElement).querySelector('tbody tr');
  return Array.from(row?.querySelectorAll('td') ?? []).map((td) =>
    (td.textContent ?? '').trim(),
  );
}

describe('DriverInvoicesComponent — invoice dates on the Paris calendar', () => {
  it('shows issued / due / paid on the Paris day and the period as written', () => {
    const cells = render(INVOICE);
    expect(cells[1]).toBe('10/1/26 - 10/31/26');
    expect(cells[6]).toBe('Oct 6, 2026');
    expect(cells[7]).toBe('Nov 5, 2026');
    expect(cells[8]).toBe('Oct 26, 2026');
  });
});
