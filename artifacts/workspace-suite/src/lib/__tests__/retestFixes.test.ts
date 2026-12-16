import { afterEach, describe, expect, it } from 'vitest';
import { lookupUnitRate, setLiveCostMotherRates } from '@/lib/costMotherLookup';
import { buildLeadPrefill } from '@/lib/leadPrefill';
import { nextVersionDraft } from '@/lib/restoreSavedQuote';
import { mergeQuotePair, mergeQuotes, openedQuoteBody, type SavedQuote } from '@/lib/savedQuotesStore';
import type { QuoteLead } from '@/lib/quoteLeadStore';

const dixieDay = {
  vessel: 'Dixie Queen',
  weeklyPeriod: 'Mon to Wed',
  dayPeriod: 'Daytime',
  groupBracket: 'Standard',
};

afterEach(() => {
  setLiveCostMotherRates(null);
});

describe('Dixie Queen prosecco', () => {
  it('returns the 2026 prosecco cell', () => {
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(6.25);
    expect(
      lookupUnitRate('Reception drink - Prosecco', {
        vessel: 'Dixie Queen',
        weeklyPeriod: 'Thur to Sun',
        dayPeriod: 'Evening',
        groupBracket: 'Standard',
      }).rate,
    ).toBe(6.25);
    expect(
      lookupUnitRate('Reception drink - Prosecco', {
        vessel: 'Thames Limo',
        weeklyPeriod: 'Mon to Sun',
        dayPeriod: 'Evening',
        groupBracket: 'Standard',
      }).rate,
    ).toBe(6.25);
  });

  it('uses a live zero as the price', () => {
    setLiveCostMotherRates({
      items: [
        {
          row: 57,
          label: 'Reception drink - Prosecco',
          rates: { 'Dixie Queen|Mon to Wed|Daytime|Standard': 0 },
        },
      ],
    });
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(0);

    setLiveCostMotherRates({
      items: [
        {
          row: 57,
          label: 'Reception drink - Prosecco',
          rates: { 'Dixie Queen|Mon to Wed|Daytime|Standard': 6.25 },
        },
      ],
    });
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(6.25);
  });
});

describe('opening one saved id', () => {
  it('shows the server body when a local copy has only a later savedAt', () => {
    const local = {
      id: 'quote-WE.19336-V1',
      savedAt: '2026-12-01T12:00:00.000Z',
      data: { clientName: 'Other package', vesselType: ['Thames Limo'] },
    };
    const remote = {
      id: 'quote-WE.19336-V1',
      updatedAt: '2026-11-30T16:49:53.000Z',
      savedAt: '2026-11-19T15:33:12.000Z',
      syncRevision: 2,
      data: { clientName: 'Maulik Patel', vesselType: ['Avontuur'], keyItems: 'AVON, SUB CANS' },
    };
    const opened = openedQuoteBody(local, remote);
    expect(opened).toBe(remote);
    expect(opened.data?.clientName).toBe('Maulik Patel');
    expect(opened.data?.keyItems).toBe('AVON, SUB CANS');
  });

  it('keeps a newer unsynced edit of the same quote', () => {
    const local = {
      updatedAt: '',
      syncRevision: 4,
      syncUpdatedAt: '2026-12-02T10:00:00.000Z',
      data: { clientName: 'Maulik Patel', vesselType: ['Avontuur'] },
    };
    const remote = {
      updatedAt: '2026-12-01T10:00:00.000Z',
      syncRevision: 3,
      data: { clientName: 'Maulik Patel', vesselType: ['Elizabethan'] },
    };
    expect(openedQuoteBody(local, remote).data?.vesselType).toEqual(['Avontuur']);
  });

  it('does not keep V1 package lines under a newer V2 title', () => {
    const local = {
      id: 'quote-WE.19330-V2',
      title: 'Katie Hamilton (V1)',
      updatedAt: '2026-11-01T10:00:00.000Z',
      syncRevision: 1,
      data: { quoteVersion: 'V1', keyItems: 'ROSE' },
    } as SavedQuote;
    const remote = {
      id: 'quote-WE.19330-V2',
      title: 'Katie Hamilton (V2)',
      updatedAt: '2026-11-02T10:00:00.000Z',
      syncRevision: 2,
      data: {},
    } as SavedQuote;
    const merged = mergeQuotePair(local, remote);
    expect(merged.title).toBe('Katie Hamilton (V2)');
    expect(merged.data?.keyItems).toBeUndefined();
  });

  it('keeps V1 and V2 when two logins saved different versions', () => {
    const v1 = {
      id: 'quote-WE.19325-V1',
      title: 'Ellis Burns (V1)',
      updatedAt: '2026-11-01T10:00:00.000Z',
      data: { quoteVersion: 'V1', keyItems: 'ROSE' },
    } as SavedQuote;
    const v2 = {
      id: 'quote-WE.19325-V2',
      title: 'Ellis Burns (V2)',
      updatedAt: '2026-11-02T10:00:00.000Z',
      grandTotal: 11692,
      data: { quoteVersion: 'V2', keyItems: '3CSD' },
      costSnapshot: { lines: [{ id: 'cans', label: '3CSD', amount: 1 }], grand: 11692 },
    } as SavedQuote;
    const summary = { ...v2, data: {}, costSnapshot: undefined };
    const merged = mergeQuotes([v1, v2], [v1, summary]);
    const ids = merged.map((row) => row.id).sort();
    expect(ids).toEqual(['quote-WE.19325-V1', 'quote-WE.19325-V2']);
    expect(merged.find((row) => row.id === v1.id)?.data?.keyItems).toBe('ROSE');
    expect(merged.find((row) => row.id === v2.id)?.data?.keyItems).toBe('3CSD');
    expect(merged.find((row) => row.id === v2.id)?.costSnapshot?.grand).toBe(11692);
  });
});

describe('cloning a quote', () => {
  it('keeps the vessel, lines, date, and timings on the new version', () => {
    const quote = {
      id: 'quote-WE.19335-V1',
      leadKey: 'WE.19335',
      title: 'Prakriti Garg (V1)',
      vesselType: 'WEOTT I (Rose)',
      eventDate: '2026-12-17',
      guestCount: '50',
      data: {
        vesselType: ['WEOTT I (Rose)'],
        eventDate: '2026-12-17',
        guestCount: '50',
        embarkation: '18:45',
        departure: '19:00',
        returnTime: '22:45',
        disembarkation: '23:00',
        keyItems: 'V1 - ROSE, CANAPES',
        quoteVersion: 'V1',
        selectedLineIds: ['background_music'],
      },
    } as SavedQuote;
    const draft = nextVersionDraft(quote, 'V2');
    expect(draft.vesselType).toEqual(['WEOTT I (Rose)']);
    expect(draft.eventDate).toBe('2026-12-17');
    expect(draft.departure).toBe('19:00');
    expect(draft.disembarkation).toBe('23:00');
    expect(draft.selectedLineIds).toEqual(['background_music']);
    expect(draft.quoteVersion).toBe('V2');
    expect(draft.keyItems).toBe('V2 - ROSE, CANAPES');
    draft.vesselType = ['WEOTT II (Avontuur)'];
    expect(draft.quoteVersion).toBe('V2');
  });
});

describe('lead periods', () => {
  it('fills weekly period, day period, and group bracket from the event date', () => {
    const lead = {
      name: 'Date only',
      referenceNumber: 'WE.90001',
      eventType: 'Social Gathering',
      fullEventDate: '2027-01-27',
      eventDateDisplay: '2027-01-27',
      vessels: 'WEOTT II (Avontuur)',
      groupSizeQuote: '35',
    } as QuoteLead;
    const prefill = buildLeadPrefill(
      lead,
      { eventDate: '', vesselType: [], guestCount: '', weeklyPeriod: '', dayPeriod: '', groupBracket: '' },
      [],
      { skipGoldPlaybook: true },
    );
    const data = prefill.data as {
      weeklyPeriod?: string;
      dayPeriod?: string;
      groupBracket?: string;
    };
    expect(data.weeklyPeriod).toBe('Mon to Thur');
    expect(data.dayPeriod).toBe('Daytime');
    expect(data.groupBracket).toBe('Standard');
  });

  it('copies a written discount percent and leaves the box blank when none is written', () => {
    const written = buildLeadPrefill(
      {
        name: 'Amy Jones',
        referenceNumber: 'WE.90002',
        eventType: 'Social Gathering',
        fullEventDate: '2027-01-27',
        repeatClient: 'Yes',
        progressNotes: 'Repeat client. 5% discount agreed.',
      } as QuoteLead,
      { eventDate: '', vesselType: [], guestCount: '' },
      [],
      { skipGoldPlaybook: true },
    );
    expect((written.data as { repeatDiscountPercent?: string }).repeatDiscountPercent).toBe('5');
    expect((written.data as { applyRepeatDiscount?: boolean }).applyRepeatDiscount).toBe(true);
    expect((written.data as { discountPercent?: string }).discountPercent).toBe('');
    expect((written.data as { repeatClient?: boolean }).repeatClient).toBe(true);
    expect(written.prefilledKeys.has('repeatDiscountPercent')).toBe(true);
    expect(written.prefilledKeys.has('discountFromLeadNotes')).toBe(true);

    const blank = buildLeadPrefill(
      {
        name: 'No percent',
        referenceNumber: 'WE.90003',
        eventType: 'Social Gathering',
        fullEventDate: '2027-01-27',
        repeatClient: 'Yes',
        progressNotes: 'Repeat client. No figure in this note.',
      } as QuoteLead,
      { eventDate: '', vesselType: [], guestCount: '' },
      [],
      { skipGoldPlaybook: true },
    );
    expect((blank.data as { repeatDiscountPercent?: string }).repeatDiscountPercent).toBe('');
    expect((blank.data as { applyRepeatDiscount?: boolean }).applyRepeatDiscount).toBe(false);
    expect((blank.data as { repeatClient?: boolean }).repeatClient).toBe(true);
    expect(blank.prefilledKeys.has('repeatDiscountPercent')).toBe(false);
    expect(blank.prefilledKeys.has('discountFromLeadNotes')).toBe(false);
  });

  it('turns on a written discount for a new client without marking them repeat', () => {
    const written = buildLeadPrefill(
      {
        name: 'New Client',
        referenceNumber: 'WE.90004',
        eventType: 'Social Gathering',
        fullEventDate: '2027-01-27',
        repeatClient: 'No',
        progressNotes: 'New enquiry. 5% discount agreed.',
      } as QuoteLead,
      { eventDate: '', vesselType: [], guestCount: '' },
      [],
      { skipGoldPlaybook: true },
    );
    expect((written.data as { repeatClient?: boolean }).repeatClient).toBe(false);
    expect((written.data as { applyClientDiscount?: boolean }).applyClientDiscount).toBe(true);
    expect((written.data as { discountPercent?: string }).discountPercent).toBe('5');
  });

  it('reads discount wording the sheet uses besides "5% discount"', () => {
    for (const progressNotes of ['5% repeat discount', 'discount: 5', '5 percent discount']) {
      const written = buildLeadPrefill(
        {
          name: 'Amy Jones',
          referenceNumber: 'WE.90002',
          eventType: 'Social Gathering',
          fullEventDate: '2027-01-27',
          repeatClient: 'Yes',
          progressNotes,
        } as QuoteLead,
        { eventDate: '', vesselType: [], guestCount: '' },
        [],
        { skipGoldPlaybook: true },
      );
      expect((written.data as { repeatDiscountPercent?: string }).repeatDiscountPercent).toBe('5');
    }
  });
});
