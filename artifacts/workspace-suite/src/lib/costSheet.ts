/**
 * Downloadable quote cost sheet (CSV) for Cost Check and Saved Quotes.
 */
import { SECTION_META } from '@/lib/quoteBuilderCatalog';
import { calcFinancials, guestRangeLabel, type LineCalc, type QuoteFormInput } from '@/lib/quoteFinance';
import type { SavedQuote } from '@/lib/savedQuotesStore';

function csvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function quoteFormFromSaved(data: Record<string, unknown> | undefined): QuoteFormInput | null {
  if (!data || typeof data !== 'object') return null;
  const vessel = data.vesselType;
  const baseCostAuto = (data as { baseCostAuto?: boolean }).baseCostAuto !== false;
  return {
    ...(data as unknown as QuoteFormInput),
    vesselType: Array.isArray(vessel) ? (vessel as string[]) : vessel ? [String(vessel)] : [],
    menuType: Array.isArray(data.menuType) ? (data.menuType as string[]) : [],
    selectedUpgrades: Array.isArray(data.selectedUpgrades) ? (data.selectedUpgrades as string[]) : [],
    selectedLineIds: Array.isArray(data.selectedLineIds) ? (data.selectedLineIds as string[]) : [],
    marginPercent: String((data as { marginPercent?: string }).marginPercent ?? ''),
    baseCostAuto,
    totalCost: baseCostAuto ? '' : String(data.totalCost ?? ''),
  };
}

/** Catalogue lines plus Section 14, so the rows add up to Total to WEOTT. */
export function linesWithContingency(fin: ReturnType<typeof calcFinancials>): LineCalc[] {
  const lines = fin.lines || [];
  if (!(fin.contingency > 0)) return lines;
  const pct = (fin.contingencyRate * 100).toFixed(2);
  return [
    ...lines,
    {
      id: 'contingency',
      section: 'contingency',
      label: `Contingency (${pct}%)`,
      unitRate: fin.contingency,
      multiplier: 1,
      amount: fin.contingency,
    },
  ];
}

export function sectionTotalsWithContingency(
  fin: ReturnType<typeof calcFinancials>,
): Record<string, number> {
  if (!(fin.contingency > 0)) return fin.sectionTotals;
  return { ...fin.sectionTotals, contingency: fin.contingency };
}

function formHasCosts(form: QuoteFormInput): boolean {
  if (Array.isArray(form.selectedLineIds) && form.selectedLineIds.length > 0) return true;
  if (form.baseCostAuto === false && String(form.totalCost ?? '').trim() !== '') return true;
  return (form.bespokeLines || []).some((line) => line.enabled && Number(line.amount));
}

export type FrozenCostSnapshot = ReturnType<typeof calcFinancials>;

/** Prices at the moment of save. Later Mother-rate edits do not change this copy. */
export function freezeCostSnapshot(fin: FrozenCostSnapshot): FrozenCostSnapshot {
  return JSON.parse(JSON.stringify(fin)) as FrozenCostSnapshot;
}

/** Saved snapshot when the quote has one. Otherwise the lines are calculated again. */
export function savedQuoteFinancials(quote: { data?: Record<string, unknown>; costSnapshot?: FrozenCostSnapshot | null }) {
  if (quote.costSnapshot?.lines?.length) return quote.costSnapshot;
  const form = quoteFormFromSaved(quote.data);
  if (!form || !formHasCosts(form)) return null;
  return calcFinancials(form);
}

/** Recalculated grand total when the quote still has its cost lines. */
export function displayGrandTotal(quote: { data?: Record<string, unknown>; grandTotal?: number | string }): number {
  return savedQuoteFinancials(quote)?.grand ?? (Number(quote.grandTotal) || 0);
}

/** Grand total stored on the saved quote. The card and the opened quote use this, not a fresh calculation. */
export function storedGrandTotal(quote: { grandTotal?: number | string }): number {
  const stored = Number(quote.grandTotal);
  return Number.isFinite(stored) ? stored : 0;
}

/** "120–150" when the saved form has an upper guest count above the lower number. */
export function savedGuestLabel(quote: {
  guestCount?: string;
  guestCountHigh?: string;
  data?: Record<string, unknown>;
}): string {
  const high = quote.guestCountHigh ?? quote.data?.guestCountHigh;
  return guestRangeLabel(quote.guestCount, high == null ? '' : String(high));
}

/** Same summary order as the Financials screen. Discount and commission appear only when applied. */
export function costSummaryRows(fin: ReturnType<typeof calcFinancials>): { label: string; amount: number }[] {
  const rows: { label: string; amount: number }[] = [
    { label: 'Total Cost to WEOTT', amount: fin.baseCost },
    { label: `Margin (${(fin.margin * 100).toFixed(1)}%)`, amount: fin.marginAmount },
  ];
  if (fin.discountAmount > 0) {
    rows.push({
      label: `Repeat Client Discount (${(fin.discountPercent * 100).toFixed(1)}%)`,
      amount: -fin.discountAmount,
    });
  }
  if (fin.clientDiscountAmount > 0) {
    rows.push({
      label: `Client Discount (${(fin.clientDiscountPercent * 100).toFixed(1)}%)`,
      amount: -fin.clientDiscountAmount,
    });
  }
  if (fin.commissionAmount > 0) {
    rows.push({
      label: `Agent Commission (${(fin.commissionPercent * 100).toFixed(1)}%)`,
      amount: fin.commissionAmount,
    });
  }
  rows.push(
    { label: 'Updated Profit', amount: fin.updatedProfit },
    { label: 'Cost to Client (exc. VAT)', amount: fin.costToClient },
    { label: 'VAT (20%)', amount: fin.vat },
    { label: 'Grand total (inc. VAT)', amount: fin.grand },
  );
  return rows;
}

function summaryCell(label: string, amount: number): string {
  if (/WEOTT/i.test(label)) return amount.toFixed(2);
  return String(Math.round(amount));
}

export function costSheetCsv(form: QuoteFormInput, title = 'Quote'): string {
  const fin = calcFinancials(form);
  const rows: (string | number)[][] = [
    ['Quote', title],
    ['Version', form.quoteVersion || 'V1'],
    ['Vessel', (form.vesselType || []).join(', ')],
    ['Event', form.eventType || ''],
    ['Guests', guestRangeLabel(form.guestCount, form.guestCountHigh) || ''],
    ['Key items', form.keyItems || ''],
    [],
    ['Cost before VAT', '', String(Math.round(fin.costToClient))],
    ['VAT (20%)', '', String(Math.round(fin.vat))],
    ['Grand total (inc. VAT)', '', String(Math.round(fin.grand))],
    [],
    ['Section', 'Line', 'Amount'],
  ];
  for (const line of linesWithContingency(fin)) {
    if (!line.amount) continue;
    const sec = SECTION_META.find((s) => s.id === line.section);
    rows.push([sec?.title || line.section, line.label, line.amount.toFixed(2)]);
  }
  rows.push([]);
  for (const row of costSummaryRows(fin)) {
    rows.push([row.label, '', summaryCell(row.label, row.amount)]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function costSheetPlainText(form: QuoteFormInput, title = 'Quote'): string {
  const fin = calcFinancials(form);
  const lines = linesWithContingency(fin)
    .filter((l) => l.amount > 0)
    .map((l) => `  ${l.label}: £${l.amount.toFixed(2)}`);
  return [
    title,
    `Version ${form.quoteVersion || 'V1'} · ${(form.vesselType || []).join(', ') || 'Vessel TBC'} · ${form.guestCount || '—'} guests`,
    form.keyItems ? `Key items: ${form.keyItems}` : '',
    `Cost before VAT: £${Math.round(fin.costToClient).toLocaleString('en-GB')}`,
    `VAT (20%): £${Math.round(fin.vat).toLocaleString('en-GB')}`,
    `Grand total (inc. VAT): £${Math.round(fin.grand).toLocaleString('en-GB')}`,
    'Cost lines',
    ...lines,
    ...costSummaryRows(fin).map((row) => {
      const pounds = /WEOTT/i.test(row.label)
        ? `£${row.amount.toFixed(2)}`
        : `£${Math.round(row.amount).toLocaleString('en-GB')}`;
      return `${row.label}: ${pounds}`;
    }),
  ]
    .filter((s) => s !== '')
    .join('\n');
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadCostSheetCsv(opts: { form: QuoteFormInput; title?: string; filename?: string }) {
  const title = opts.title || 'Quote';
  const stem = (opts.filename || title).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-');
  const csv = costSheetCsv(opts.form, title);
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${stem}-cost-sheet.csv`);
}

export function downloadSavedQuoteCostSheet(quote: SavedQuote) {
  const form = quoteFormFromSaved(quote.data);
  if (!form) return false;
  downloadCostSheetCsv({
    form,
    title: quote.title,
    filename: `${quote.referenceNumber || quote.leadKey}-${quote.data?.quoteVersion || 'V1'}`,
  });
  return true;
}
