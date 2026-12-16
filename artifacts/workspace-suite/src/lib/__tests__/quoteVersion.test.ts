import { describe, expect, it } from 'vitest';
import {
  findSavedQuoteByVersion,
  nextFreeQuoteVersion,
  nextQuoteVersion,
  quoteLeadKey,
  quoteVersionOf,
  retitleQuoteVersion,
  savedQuoteId,
} from '@/lib/quoteBuilderCatalog';
import { nextVersionDraft } from '@/lib/restoreSavedQuote';
import { storedGrandTotal } from '@/lib/costSheet';
import type { SavedQuote } from '@/lib/savedQuotesStore';

describe('next quote version', () => {
  it('adds one to the version on the card', () => {
    expect(nextQuoteVersion('V1')).toBe('V2');
    expect(nextQuoteVersion('V2')).toBe('V3');
    expect(nextQuoteVersion('BF Costs')).toBe('V1');
  });

  it('skips a version that already has its own card', () => {
    const quotes = [
      { id: savedQuoteId('WE.19282', 'V1'), leadKey: 'WE.19282', data: { quoteVersion: 'V1' } },
      { id: savedQuoteId('WE.19282', 'V2'), leadKey: 'WE.19282', data: { quoteVersion: 'V2' } },
    ];
    expect(nextFreeQuoteVersion(quotes, 'WE.19282', 'V1')).toBe('V3');
    expect(savedQuoteId('WE.19282', 'V3')).not.toBe(quotes[0].id);
  });

  it('copies V2 and a later version without replacing the earlier quote', () => {
    const source = {
      id: savedQuoteId('WE.19335', 'V1'),
      leadKey: 'WE.19335',
      title: 'Prakriti Garg (V1)',
      vesselType: 'WEOTT I (Rose)',
      eventDate: '2026-12-17',
      guestCount: '50',
      grandTotal: 1000,
      data: {
        vesselType: ['WEOTT I (Rose)'],
        eventDate: '2026-12-17',
        selectedLineIds: ['background_music'],
        keyItems: 'V1 item',
        quoteVersion: 'V1',
        embarkation: '18:45',
        departure: '19:00',
      },
    } as SavedQuote;
    const v2 = nextVersionDraft(source, 'V2');
    const v4 = nextVersionDraft(source, 'V4');
    (v2.selectedLineIds as string[]).push('wifi');
    v2.keyItems = 'edited on V2';
    v4.eventDate = '2027-01-01';
    expect(savedQuoteId('WE.19335', 'V2')).toBe('quote-WE.19335-V2');
    expect(savedQuoteId('WE.19335', 'V4')).toBe('quote-WE.19335-V4');
    expect(savedQuoteId('WE.19335', 'V2')).not.toBe(source.id);
    expect(savedQuoteId('WE.19335', 'V4')).not.toBe(source.id);
    expect(source.data?.quoteVersion).toBe('V1');
    expect(source.data?.keyItems).toBe('V1 item');
    expect(source.data?.selectedLineIds).toEqual(['background_music']);
    expect(source.data?.eventDate).toBe('2026-12-17');
    expect(v2.vesselType).toEqual(['WEOTT I (Rose)']);
    expect(v2.departure).toBe('19:00');
    expect(v4.departure).toBe('19:00');
    expect(storedGrandTotal({ grandTotal: 1000 })).toBe(1000);
    expect(storedGrandTotal({ grandTotal: 2400 })).toBe(2400);
  });

  it('refuses the shared quote-draft id', () => {
    expect(quoteLeadKey({ fallbackKey: 'quote-draft' })).toBe('');
    expect(savedQuoteId('quote-draft', 'V1')).toBe('');
    expect(savedQuoteId('quote-draft', 'V2')).toBe('');
    expect(savedQuoteId('WE.19306', 'V2')).toBe('quote-WE.19306-V2');
  });

  it('opens the quote whose lead key matches, even when the costs match another lead', () => {
    const shared = { guestCount: '50', grandTotal: 9558 };
    const quotes = [
      { id: savedQuoteId('WE.19314', 'V1'), leadKey: 'WE.19314', data: { quoteVersion: 'V1', ...shared, keyItems: 'ROSE' } },
      {
        id: savedQuoteId('WE.19299', 'V1'),
        leadKey: 'WE.19299',
        data: { quoteVersion: 'V1', ...shared, keyItems: 'ROSE, REMOVE PHOTOGRAPHER' },
      },
    ];
    expect(findSavedQuoteByVersion(quotes, 'WE.19314', 'V1')?.id).toBe('quote-WE.19314-V1');
    expect(findSavedQuoteByVersion(quotes, 'WE.19299', 'V1')?.data.keyItems).toContain('REMOVE PHOTOGRAPHER');
  });

  it('reads the version from the saved form and retitles only that token', () => {
    expect(quoteVersionOf({ data: { quoteVersion: 'V1' }, title: 'WE.19282_V1 (V1)' })).toBe('V1');
    expect(retitleQuoteVersion('Proposal - Tracy - WE.19282_V1 (V1)', 'V1', 'V2')).toBe(
      'Proposal - Tracy - WE.19282_V2 (V2)',
    );
    expect(retitleQuoteVersion('WE.19282_V10', 'V1', 'V2')).toBe('WE.19282_V10');
  });
});
