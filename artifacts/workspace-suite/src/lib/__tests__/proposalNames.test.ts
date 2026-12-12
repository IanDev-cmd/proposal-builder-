import { beforeEach, describe, expect, it } from 'vitest';
import {
  consumeProposalJustGenerated,
  forgetProposalName,
  markProposalJustGenerated,
  mergeProposalNames,
  readProposalNameSnapshot,
  rememberProposalName,
  type GeneratedProposal,
} from '@/lib/proposalStore';

const sample: GeneratedProposal = {
  id: 'proposal-1',
  createdAt: '2026-12-12T10:00:00.000Z',
  eventDate: '2027-06-08',
  title: 'Proposal - Emanuela Fiani',
  filename: 'Proposal - Emanuela Fiani for Abbvie EMEA - WE.19322_V2.pdf',
  vesselType: 'WEOTT V',
  eventType: 'Social',
  guestCount: '200',
  grandTotal: 44591,
  pdfDataUrl: `data:application/pdf;base64,${'A'.repeat(4000)}`,
  leadName: 'Emanuela Fiani',
  referenceNumber: 'WE.19322',
};

describe('proposal name snapshot', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('stores the document name without the PDF body', () => {
    rememberProposalName(sample);
    const names = readProposalNameSnapshot();
    expect(names).toHaveLength(1);
    expect(names[0]?.filename).toBe(sample.filename);
    expect(names[0]).not.toHaveProperty('pdfDataUrl');
    expect(JSON.stringify(names)).not.toContain('base64');
  });

  it('keeps earlier names when a new proposal is added', () => {
    rememberProposalName(sample);
    mergeProposalNames([
      {
        ...sample,
        id: 'proposal-2',
        filename: 'Second.pdf',
        createdAt: '2026-12-12T11:00:00.000Z',
        pdfDataUrl: '',
      },
    ]);
    expect(readProposalNameSnapshot().map((row) => row.id)).toEqual(['proposal-2', 'proposal-1']);
  });

  it('removes a deleted name', () => {
    rememberProposalName(sample);
    forgetProposalName(sample.id);
    expect(readProposalNameSnapshot()).toEqual([]);
  });

  it('opens the preview flag only once after generation', () => {
    markProposalJustGenerated('proposal-9');
    expect(consumeProposalJustGenerated()).toBe('proposal-9');
    expect(consumeProposalJustGenerated()).toBeNull();
  });
});
