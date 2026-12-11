import { afterEach, describe, expect, it } from 'vitest';
import { lookupUnitRate, setLiveCostMotherRates } from '@/lib/costMotherLookup';
import { buildLeadPrefill } from '@/lib/leadPrefill';
import { nextVersionDraft } from '@/lib/restoreSavedQuote';
import { openedQuoteBody, type SavedQuote } from '@/lib/savedQuotesStore';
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
  it('returns 5.25 and leaves Thames Limo at 5.00', () => {
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(5.25);
    expect(
      lookupUnitRate('Reception drink - Prosecco', {
        vessel: 'Dixie Queen',
        weeklyPeriod: 'Thur to Sun',
        dayPeriod: 'Evening',
        groupBracket: 'Standard',
      }).rate,
    ).toBe(5.25);
    expect(
      lookupUnitRate('Reception drink - Prosecco', {
        vessel: 'Thames Limo',
        weeklyPeriod: 'Mon to Sun',
        dayPeriod: 'Evening',
        groupBracket: 'Standard',
      }).rate,
    ).toBe(5);
  });

  it('prefers a live catalog rate and does not let a live zero wipe 5.25', () => {
    setLiveCostMotherRates({
      items: [
        {
          row: 57,
          label: 'Reception drink - Prosecco',
          rates: { 'Dixie Queen|Mon to Wed|Daytime|Standard': 0 },
        },
      ],
    });
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(5.25);

    setLiveCostMotherRates({
      items: [
        {
          row: 57,
          label: 'Reception drink - Prosecco',
          rates: { 'Dixie Queen|Mon to Wed|Daytime|Standard': 5.25 },
        },
      ],
    });
    expect(lookupUnitRate('Reception drink - Prosecco', dixieDay).rate).toBe(5.25);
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
    expect((written.data as { discountPercent?: string }).discountPercent).toBe('5');
    expect(written.prefilledKeys.has('discountPercent')).toBe(true);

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
    expect((blank.data as { discountPercent?: string }).discountPercent).toBe('');
    expect(blank.prefilledKeys.has('discountPercent')).toBe(false);
  });
});
