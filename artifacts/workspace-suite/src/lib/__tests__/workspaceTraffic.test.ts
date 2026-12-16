import { describe, expect, it } from 'vitest';
import { planQuoteSave, planQuoteSync, serverNewerNotice } from '@/lib/workspaceTraffic';

const body = { guestCount: '180', selectedLineIds: ['staff_chef'] };

describe('planQuoteSync', () => {
  it('fetches when the server is newer even if this device already has the form', () => {
    expect(
      planQuoteSync({
        local: { id: 'quote-WE.19296-V1', updatedAt: '2026-10-22T09:50:52.000Z', data: body, syncRevision: 4 },
        remote: { id: 'quote-WE.19296-V1', updatedAt: '2026-11-03T18:40:14.000Z', syncRevision: 2 },
        deleted: false,
      }),
    ).toBe('fetch');
  });

  it('fetches a newer server approval instead of keeping a local disapproval', () => {
    expect(
      planQuoteSync({
        local: {
          id: 'quote-WE.19333-V2',
          updatedAt: '2026-11-19T17:00:00.000Z',
          reviewStatus: 'disapproved',
          data: body,
        },
        remote: {
          id: 'quote-WE.19333-V2',
          updatedAt: '2026-11-20T13:36:12.000Z',
          reviewStatus: 'approved',
          grandTotal: 11484,
        },
        deleted: false,
      }),
    ).toBe('fetch');
  });

  it('uploads only when the local edit is newer', () => {
    expect(
      planQuoteSync({
        local: { id: 'quote-WE.19296-V1', updatedAt: '2026-11-04T10:00:00.000Z', data: body },
        remote: { id: 'quote-WE.19296-V1', updatedAt: '2026-11-03T18:40:14.000Z' },
        deleted: false,
      }),
    ).toBe('upload');
  });

  it('keeps an equal revision', () => {
    expect(
      planQuoteSync({
        local: { id: 'q', updatedAt: '2026-11-03T18:40:14.000Z', syncRevision: 3, savedAt: '2026-10-22T09:50:52.000Z', data: body },
        remote: { id: 'q', updatedAt: '2026-11-03T18:40:14.000Z', syncRevision: 3, savedAt: '2026-10-22T09:50:52.000Z' },
        deleted: false,
      }),
    ).toBe('keep');
  });

  it('does not delete the server row for a stale tombstone', () => {
    expect(
      planQuoteSync({
        local: null,
        remote: { id: 'quote-WE.19306-V2', updatedAt: '2026-11-03T18:40:11.000Z' },
        deleted: true,
        deletedThisSession: false,
      }),
    ).toBe('fetch');
  });

  it('drops the server row only when this session deleted it', () => {
    expect(
      planQuoteSync({
        local: null,
        remote: { id: 'quote-WE.19254-V3' },
        deleted: true,
        deletedThisSession: true,
      }),
    ).toBe('drop-remote');
  });
});

describe('planQuoteSave', () => {
  const draft = { guestCount: '70', lines: ['3CSD'] };

  it('inserts a clone that the server has never seen', () => {
    expect(planQuoteSave({ remote: null, draft })).toBe('insert');
  });

  it('saves when this browser already has the server time', () => {
    expect(
      planQuoteSave({
        remote: { updatedAt: '2026-12-11T18:04:05.123Z', data: draft },
        localUpdatedAt: '2026-12-11T18:04:05.123Z',
        draft: { ...draft, guestCount: '80' },
      }),
    ).toBe('save');
  });

  it('adopts the server time when the document matches, then continues', () => {
    expect(
      planQuoteSave({
        remote: { updatedAt: '2026-12-11T18:04:05.123Z', data: draft },
        localUpdatedAt: '',
        draft,
      }),
    ).toBe('adopt-and-save');
  });

  it('stops when a newer server row has different lines', () => {
    expect(
      planQuoteSave({
        remote: { updatedAt: '2026-12-11T18:04:05.123Z', data: { ...draft, lines: ['ROSE'] } },
        localUpdatedAt: '2026-12-11T18:00:00.000Z',
        draft,
      }),
    ).toBe('conflict');
  });

  it('saves when the revision token matches even if updatedAt moved', () => {
    expect(
      planQuoteSave({
        remote: { updatedAt: '2026-12-11T18:04:05.123Z', syncRevision: 4, data: { ...draft, lines: ['ROSE'] } },
        localUpdatedAt: '2020-01-01T00:00:00.000Z',
        localRevision: 4,
        draft,
      }),
    ).toBe('save');
  });

  it('still stops when the revision token differs and the server row is newer', () => {
    expect(
      planQuoteSave({
        remote: { updatedAt: '2026-12-11T18:04:05.123Z', syncRevision: 5, data: { ...draft, lines: ['ROSE'] } },
        localUpdatedAt: '2020-01-01T00:00:00.000Z',
        localRevision: 4,
        draft,
      }),
    ).toBe('conflict');
  });
});

describe('serverNewerNotice', () => {
  it('names the lead and the later server time', () => {
    const notice = serverNewerNotice({
      updatedAt: '2026-12-10T15:04:00.000Z',
      leadName: 'Ellis Burns',
    });
    expect(notice.title).toBe('The server copy is newer');
    expect(notice.description).toContain('Ellis Burns');
    expect(notice.description).toContain('UTC');
  });
});
