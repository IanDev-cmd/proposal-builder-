/**
 * Sends one quote to Finance.gs so Apps Script can redo the arithmetic.
 * A mismatch emails the developer from that script.
 * This module never toasts, alerts, or throws into the quote screen.
 */
import { callAppsScript } from '@/lib/appsScriptClient';
import { isAppsScriptConfigured } from '@/lib/backendUrls';
import { getQuoteLines } from '@/lib/quoteBuilderCatalog';
import { calcFinancials, type QuoteFormInput } from '@/lib/quoteFinance';

export function reportFinanceQuietly(
  form: QuoteFormInput,
  fin: ReturnType<typeof calcFinancials>,
  reference?: string,
): void {
  try {
    if (!isAppsScriptConfigured()) return;
    const catalog = new Map(getQuoteLines().map((line) => [line.id, line]));
    const lines = (fin.lines || []).map((line) => {
      const cat = catalog.get(line.id);
      const fixed = !cat || line.note === 'Quote Sheet amount override';
      return {
        id: line.id,
        unitRate: line.unitRate,
        multiplier: cat?.multiplier || 'set',
        staffBuffer: cat?.staffBuffer ?? null,
        fixed,
        fixedAmount: line.amount,
      };
    });
    const typed = parseFloat(form.totalCost);
    const manualWeott =
      form.baseCostAuto !== true && String(form.totalCost ?? '').trim() !== '' && Number.isFinite(typed)
        ? typed
        : null;
    void callAppsScript('FinanceCheck', {
      reference: reference || '',
      embarkation: form.embarkation || '',
      departure: form.departure || '',
      returnTime: form.returnTime || '',
      disembarkation: form.disembarkation || '',
      guests: parseFloat(form.guestCount) || 0,
      tables: parseFloat(form.noOfTables || '') || 0,
      marginRate: fin.margin,
      repeatPct: fin.discountPercent,
      clientPct: fin.clientDiscountPercent,
      commissionPct: fin.commissionPercent,
      manualWeott,
      lines,
      stated: {
        hours: fin.hours,
        weott: fin.baseCost,
        margin: fin.marginAmount,
        costToClient: fin.costToClient,
        vat: fin.vat,
        grand: fin.grand,
        profit: fin.updatedProfit,
      },
    }).catch(() => {
      /* Apps Script being unreachable is not a quote error. */
    });
  } catch {
    /* The math check never raises a toast or an alert. */
  }
}
