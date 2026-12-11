import { describe, expect, it } from 'vitest';
import { costSheetCsv, costSheetPlainText, displayGrandTotal, freezeCostSnapshot, linesWithContingency, savedGuestLabel, savedQuoteFinancials, storedGrandTotal } from '@/lib/costSheet';
import { calcFinancials, money, type QuoteFormInput } from '@/lib/quoteFinance';

function form(overrides: Partial<QuoteFormInput> = {}): QuoteFormInput {
  return {
    vesselType: ['WEOTT I (Rose)'],
    eventType: 'Christmas Event',
    eventDate: '2026-12-10',
    guestCount: '55',
    embarkation: '18:00',
    departure: '18:00',
    returnTime: '23:30',
    disembarkation: '23:30',
    menuType: [],
    repeatClient: false,
    totalCost: '',
    baseCostAuto: true,
    selectedUpgrades: [],
    marginPercent: '25',
    weeklyPeriod: 'Mon to Thur',
    dayPeriod: 'Evening',
    groupBracket: 'Standard',
    noOfTables: '',
    selectedLineIds: ['in_house_unit_management_packing_team'],
    lineAmountOverrides: { 'Unit Management (Packing team)': 1000 },
    ...overrides,
  };
}

describe('cost sheet contingency row', () => {
  it('prints contingency so the rows add up to Total to WEOTT', () => {
    const input = form();
    const fin = calcFinancials(input);
    const csv = costSheetCsv(input, 'Christmas Event V1');
    expect(csv).toContain('Contingency (2.25%)');
    const before = csv.indexOf('Cost before VAT');
    const vat = csv.indexOf('VAT (20%)');
    const grand = csv.indexOf('Grand total (inc. VAT)');
    const lines = csv.indexOf('Unit Management (Packing team)');
    expect(before).toBeGreaterThan(-1);
    expect(before).toBeLessThan(vat);
    expect(vat).toBeLessThan(grand);
    expect(grand).toBeLessThan(lines);
    expect(csv).toContain(`,${Math.round(fin.costToClient)}`);
    expect(csv).toContain(`,${Math.round(fin.vat)}`);
    expect(csv).toContain(`,${Math.round(fin.grand)}`);
    const text = costSheetPlainText(input, 'Christmas Event V1');
    expect(text.indexOf('Cost before VAT')).toBeLessThan(text.indexOf('VAT (20%)'));
    expect(text.indexOf('VAT (20%)')).toBeLessThan(text.indexOf('Grand total (inc. VAT)'));
    expect(text.indexOf('Grand total (inc. VAT)')).toBeLessThan(text.indexOf('Cost lines'));
    expect(csv).toContain(fin.contingency.toFixed(2));
    const lineSum = linesWithContingency(fin).reduce((sum, line) => sum + (line.amount || 0), 0);
    expect(money(lineSum)).toBe(fin.baseCost);
  });

  it('adds margin, discount, commission, and updated profit after the cost lines', () => {
    const input = form({
      repeatClient: true,
      discountPercent: '5',
      agentReferral: true,
      commissionPercent: '10',
    });
    const fin = calcFinancials(input);
    expect(fin.discountAmount).toBeGreaterThan(0);
    expect(fin.commissionAmount).toBeGreaterThan(0);
    const csv = costSheetCsv(input, 'Quote');
    const lines = csv.indexOf('Unit Management (Packing team)');
    const margin = csv.indexOf('Margin (');
    const discount = csv.indexOf('Repeat Client Discount');
    const commission = csv.indexOf('Agent Commission');
    const profit = csv.indexOf('Updated Profit');
    expect(lines).toBeLessThan(margin);
    expect(margin).toBeLessThan(discount);
    expect(discount).toBeLessThan(commission);
    expect(commission).toBeLessThan(profit);
    expect(csv).toContain('Total Cost to WEOTT');
    expect(csv).toContain('Cost to Client (exc. VAT)');
    expect(csv).toContain('Grand total (inc. VAT)');
    const text = costSheetPlainText(input, 'Quote');
    expect(text.indexOf('Cost lines')).toBeLessThan(text.indexOf('Repeat Client Discount'));
    expect(text.indexOf('Repeat Client Discount')).toBeLessThan(text.indexOf('Agent Commission'));
    expect(text.indexOf('Agent Commission')).toBeLessThan(text.indexOf('Updated Profit'));
    const without = costSheetPlainText(form(), 'Quote');
    expect(without).toContain('Updated Profit');
    expect(without).not.toContain('Repeat Client Discount');
    expect(without).not.toContain('Agent Commission');
  });

  it('uses the recalculated grand total when cost lines were saved', () => {
    const input = form();
    const fin = calcFinancials(input);
    expect(displayGrandTotal({ grandTotal: 1, data: input as unknown as Record<string, unknown> })).toBe(fin.grand);
    expect(displayGrandTotal({ grandTotal: 11582 })).toBe(11582);
  });

  it('keeps the stored grand and shows an upper guest count', () => {
    const input = form({ guestCount: '120', guestCountHigh: '150' });
    expect(storedGrandTotal({ grandTotal: 11692, data: input as unknown as Record<string, unknown> })).toBe(11692);
    expect(savedGuestLabel({ guestCount: '120', data: { guestCountHigh: '150' } })).toBe('120–150');
    expect(savedGuestLabel({ guestCount: '70', data: {} })).toBe('70');
    expect(savedGuestLabel({ guestCount: '120', guestCountHigh: '150' })).toBe('120–150');
    expect(savedGuestLabel({ guestCount: '70' })).toBe('70');
  });

  it('keeps a frozen snapshot when live rates would change the grand', () => {
    const input = form({ guestCount: '70', vesselType: ['Avontuur'] });
    const fin = calcFinancials(input);
    const snapshot = freezeCostSnapshot(fin);
    const dearer = form({
      guestCount: '70',
      vesselType: ['Avontuur'],
      baseCostAuto: false,
      totalCost: '20000',
    });
    const viewed = savedQuoteFinancials({
      grandTotal: fin.grand,
      costSnapshot: snapshot,
      data: dearer as unknown as Record<string, unknown>,
    });
    expect(calcFinancials(dearer).grand).not.toBe(fin.grand);
    expect(viewed?.grand).toBe(fin.grand);
    expect(viewed?.lines).toEqual(snapshot.lines);
    expect(storedGrandTotal({ grandTotal: 11692 })).toBe(11692);
  });
});
