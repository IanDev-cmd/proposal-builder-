import { markOpenQuoteDraft, quoteDraftKey, saveQuoteDraft } from '@/lib/quoteDraftStore';
import { clearQuoteLead, markQuoteBuilderStartAt, setQuoteLead, type QuoteLead } from '@/lib/quoteLeadStore';
import {
  nextFreeQuoteVersion,
  quoteVersionOf,
  retitleQuoteVersion,
  savedQuoteId,
} from '@/lib/quoteBuilderCatalog';
import {
  clearFreshQuoteBuilderFlag,
  emitRemountQuoteBuilder,
} from '@/lib/quoteBuilderSession';
import { consumePendingGenerate, getSavedQuote, persistSavedQuote, type SavedQuote } from '@/lib/savedQuotesStore';
import { isQuoteStaleConflict } from '@/lib/workspaceCloud';
import { serverNewerNotice } from '@/lib/workspaceTraffic';
import { coerceApplyClientDiscount } from '@/lib/quoteFinance';

/** Quote Builder Event Core (wizard step 1). */
export const EVENT_CORE_STEP = 1;

/** Quote Builder Cost Lines (Sections 1–13 / upgrades). */
export const COST_LINES_STEP = 4;

function wizardStep(step?: number): number {
  return Number(step) >= 1 && Number(step) <= 7 ? Number(step) : EVENT_CORE_STEP;
}

function initialsFrom(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

/** Company inside "Proposal - Name (Company) - REF". */
export function companyFromQuoteTitle(title?: string | null): string {
  const match = String(title || '').match(/^Proposal\s*-\s*.+?\(([^)]+)\)\s*-/i);
  return match?.[1]?.trim() || '';
}

/**
 * The lead attached to a saved quote. Older rows stored the name and reference
 * on the quote itself and left `lead` empty, which named the PDF "Contact TBC".
 */
export function leadFromSavedQuote(quote: Pick<SavedQuote, 'lead' | 'leadName' | 'referenceNumber' | 'title' | 'eventType' | 'eventDate' | 'guestCount' | 'vesselType'> | null | undefined): QuoteLead | null {
  if (!quote) return null;
  if (quote.lead && (quote.lead.name || quote.lead.referenceNumber)) return quote.lead;
  const name = String(quote.leadName || '').trim();
  const referenceNumber = String(quote.referenceNumber || '').trim();
  if (!name && !referenceNumber) return null;
  return {
    id: 0,
    name,
    email: '',
    phone: '',
    designation: '',
    company: companyFromQuoteTitle(quote.title),
    referenceNumber,
    initials: initialsFrom(name),
    color: '#FF5A45',
    eventType: quote.eventType || undefined,
    eventDateDisplay: quote.eventDate || undefined,
    groupSize: quote.guestCount || undefined,
    vessels: quote.vesselType || undefined,
  };
}

/** Form fields from the quote row when the saved form body left them blank. */
export function quoteFormPatch(quote: SavedQuote): Record<string, unknown> {
  const data = quote.data && typeof quote.data === 'object' ? { ...quote.data } : {};
  const vessels = vesselList(quote, data);
  if (vessels.length) data.vesselType = vessels;
  if (!data.eventType && quote.eventType) data.eventType = quote.eventType;
  if ((data.guestCount == null || data.guestCount === '') && quote.guestCount) data.guestCount = String(quote.guestCount);
  if (!data.eventDate && quote.eventDate) data.eventDate = quote.eventDate;
  if (Array.isArray(data.selectedLineIds)) {
    data.selectedLineIds = data.selectedLineIds.map((id) => String(id)).filter(Boolean);
  }
  return coerceApplyClientDiscount(data);
}

/** Load a saved quote into Quote Builder (lead + draft). Does not navigate. */
export async function restoreSavedQuote(quote: SavedQuote, step?: number): Promise<void> {
  const openAt = step ?? wizardStep(quote.step);
  clearFreshQuoteBuilderFlag();
  consumePendingGenerate();
  const named = leadFromSavedQuote(quote);
  if (named) setQuoteLead(named);
  else clearQuoteLead();
  markQuoteBuilderStartAt(openAt);
  const version = String((quote.data as { quoteVersion?: string } | undefined)?.quoteVersion || 'V1');
  markOpenQuoteDraft(quote.leadKey, version);
  await saveQuoteDraft({
    leadKey: quoteDraftKey(quote.leadKey, version),
    step: openAt,
    data: quoteFormPatch(quote),
    leadName: quote.leadName,
    referenceNumber: quote.referenceNumber,
  });
  emitRemountQuoteBuilder();
}

function vesselList(quote: SavedQuote, data: Record<string, unknown>): string[] {
  const current = data.vesselType;
  if (Array.isArray(current) && current.some((item) => String(item).trim())) {
    return current.map((item) => String(item));
  }
  if (typeof current === 'string' && current.trim()) return [current.trim()];
  return String(quote.vesselType || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Copy of one quote for the next version. Vessel, lines, date, and timings stay with the copy. */
export function nextVersionDraft(quote: SavedQuote, next: string): Record<string, unknown> {
  const current = quoteVersionOf(quote);
  const data: Record<string, unknown> =
    quote.data && typeof quote.data === 'object'
      ? (JSON.parse(JSON.stringify(quote.data)) as Record<string, unknown>)
      : {};
  const vessels = vesselList(quote, data);
  data.vesselType = vessels;
  if (!data.eventType && quote.eventType) data.eventType = quote.eventType;
  if ((data.guestCount == null || data.guestCount === '') && quote.guestCount) data.guestCount = String(quote.guestCount);
  if (!data.eventDate && quote.eventDate) data.eventDate = quote.eventDate;
  data.embarkation = data.embarkation ?? '';
  data.departure = data.departure ?? '';
  data.returnTime = data.returnTime ?? '';
  data.disembarkation = data.disembarkation ?? '';
  data.quoteVersion = next;
  data.costApproved = false;
  if (typeof data.keyItems === 'string') {
    data.keyItems = retitleQuoteVersion(data.keyItems, current, next);
  }
  return data;
}

/**
 * Copy the chosen quote onto the next version and open it at Event Core.
 * The source card is not updated. The new version can then change vessel and save as itself.
 */
export async function startNextQuoteVersion(quote: SavedQuote, existing: SavedQuote[]): Promise<SavedQuote> {
  const current = quoteVersionOf(quote);
  const next = nextFreeQuoteVersion(existing, quote.leadKey, current);
  const data = nextVersionDraft(quote, next);
  const vessels = vesselList(quote, data);
  const id = savedQuoteId(quote.leadKey, next);
  const input = {
    id,
    leadKey: quote.leadKey,
    leadName: quote.leadName,
    referenceNumber: quote.referenceNumber,
    title: retitleQuoteVersion(quote.title, current, next),
    vesselType: vessels.join(', '),
    eventType: String(data.eventType || quote.eventType || ''),
    guestCount: String(data.guestCount || quote.guestCount || ''),
    eventDate: String(data.eventDate || quote.eventDate || ''),
    grandTotal: quote.grandTotal,
    step: EVENT_CORE_STEP,
    data,
    lead: quote.lead,
    reviewStatus: 'pending' as const,
  };
  let created: SavedQuote;
  try {
    created = await persistSavedQuote(input);
  } catch (err) {
    if (isQuoteStaleConflict(err)) {
      const remote = getSavedQuote(id);
      if (remote) {
        await restoreSavedQuote(remote, EVENT_CORE_STEP);
        const notice = serverNewerNotice(remote);
        const conflict = new Error(notice.description) as Error & { serverNewer?: boolean; noticeTitle?: string };
        conflict.serverNewer = true;
        conflict.noticeTitle = notice.title;
        throw conflict;
      }
    }
    const local = (err as { localSaved?: boolean }).localSaved ? getSavedQuote(id) : null;
    if (!local) throw err;
    created = local;
  }
  await restoreSavedQuote(created, EVENT_CORE_STEP);
  return created;
}
