import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildLeadPrefill } from '@/lib/leadPrefill';
import { parseProgressNotesFinance } from '@/lib/progressNotesFinance';
import { lookupUnitRate, setLiveCostMotherRates } from '@/lib/costMotherLookup';
import { buildStargtmPayload, calcFinancials, type QuoteFormInput } from '@/lib/quoteFinance';
import { savedGuestLabel } from '@/lib/costSheet';
import type { QuoteLead } from '@/lib/quoteLeadStore';

const libDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function hire(vessel: string, weekly: string, day: string) {
  return lookupUnitRate('Vessel/Venue Hire', {
    vessel,
    weeklyPeriod: weekly,
    dayPeriod: day,
    groupBracket: 'Standard',
  }).rate;
}

describe('2026 cost snapshot', () => {
  it('prices Dixie Queen and Elizabethan hire from the 2026 cells', () => {
    setLiveCostMotherRates(null);
    expect(hire('Elizabethan', 'Mon to Wed', 'Daytime')).toBe(1250);
    expect(hire('Elizabethan', 'Mon to Wed', 'Evening')).toBe(1450);
    expect(hire('Elizabethan', 'Thur to Sun', 'Evening')).toBe(1675);
    expect(hire('Dixie Queen', 'Mon to Wed', 'Daytime')).toBe(1900);
    expect(hire('Dixie Queen', 'Thur to Sun', 'Daytime')).toBe(2025);
    expect(hire('Dixie Queen', 'Mon to Wed', 'Evening')).toBe(2175);
    expect(hire('Dixie Queen', 'Thur to Sun', 'Evening')).toBe(2575);
  });

  it('has no retired cost snapshot in the rate files', () => {
    const retiredYear = ['20', '23'].join('');
    const retiredWorkbook = `(${7}).xlsx`;
    const names = ['costMotherRates.generated.json', 'costMotherLookup.ts', 'catalogSync.ts'];
    for (const name of names) {
      const text = readFileSync(join(libDir, name), 'utf8');
      expect(text).not.toContain(retiredYear);
      expect(text).not.toContain(retiredWorkbook);
    }
    const snapshot = readFileSync(join(libDir, 'costMotherRates.generated.json'), 'utf8');
    expect(snapshot).toContain('WEOTT - Client Data and Quote Sheet.xlsx');
  });
});

describe('Nexus Update Review Verification', () => {
  it('does not auto-prefill discountPercent from progress notes', () => {
    const hints = parseProgressNotesFinance('Client requested 10% discount for repeat booking');
    expect(hints.discountPercent).toBeUndefined();
  });
});

describe('lead notes money tags', () => {
  it('marks a discount and a commission that were written in the notes', () => {
    const written = buildLeadPrefill(
      {
        name: 'Amy Jones',
        referenceNumber: 'WE.90002',
        eventType: 'Social Gathering',
        fullEventDate: '2027-01-27',
        repeatClient: 'Yes',
        source: 'Event Agency',
        progressNotes: 'Repeat client. 5% discount agreed. 10% commission.',
        bestTimeToCall: 'After 6pm',
      } as QuoteLead,
      { eventDate: '', vesselType: [], guestCount: '', bestTimeToCall: '' },
      ['Event Agency'],
      { skipGoldPlaybook: true },
    );
    expect((written.data as { repeatDiscountPercent?: string }).repeatDiscountPercent).toBe('');
    expect((written.data as { applyRepeatDiscount?: boolean }).applyRepeatDiscount).toBe(false);
    expect(written.prefilledKeys.has('discountFromLeadNotes')).toBe(false);
    expect((written.data as { commissionPercent?: string }).commissionPercent).toBe('10');
    expect(written.prefilledKeys.has('commissionFromLeadNotes')).toBe(true);
    expect((written.data as { bestTimeToCall?: string }).bestTimeToCall).toBe('After 6pm');
  });
});

describe('guest range on the proposal payload', () => {
  it('uses the same label as a saved quote', () => {
    const form: QuoteFormInput = {
      vesselType: ['WEOTT I (Rose)'],
      eventType: 'Christmas Event',
      eventDate: '2026-12-10',
      guestCount: '120',
      guestCountHigh: '150',
      embarkation: '18:00',
      departure: '18:00',
      returnTime: '22:00',
      disembarkation: '22:30',
      menuType: [],
      repeatClient: false,
      totalCost: '1000',
      baseCostAuto: false,
      marginPercent: '25',
      selectedUpgrades: [],
      selectedLineIds: [],
    };
    const payload = buildStargtmPayload({ form, financials: calcFinancials(form) });
    const label = savedGuestLabel({ guestCount: '120', guestCountHigh: '150' });
    expect(payload.lead.guest_range).toBe(label);
    expect(payload.calculations.guest_range).toBe('120–150');
  });
});
