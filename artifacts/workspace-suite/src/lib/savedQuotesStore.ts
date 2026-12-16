/**
 * Saved Quotes — IndexedDB `savedQuotes` in nexus-workspace is the source of
 * truth. An in-memory list is updated on every write so the current tab always
 * sees the quote. localStorage is a best-effort mirror (full payload, then a
 * slim copy if quota is exceeded).
 */
import type { QuoteLead } from '@/lib/quoteLeadStore';
import {
  WORKSPACE_STORES,
  workspaceGet,
  workspaceGetAll,
  workspacePut,
  workspacePutAll,
  workspaceDelete,
  workspaceClear,
} from '@/lib/nexusWorkspaceDb';
import {
  cloudDeleteQuote,
  cloudGetQuote,
  cloudPutQuote,
  cloudClearQuotes,
  isQuoteDeletedConflict,
  isQuoteStaleConflict,
  QuoteStaleConflict,
} from '@/lib/workspaceCloud';
import { planQuoteSave } from '@/lib/workspaceTraffic';
import { dequeueSyncOutbox, enqueueSyncOutbox } from '@/lib/syncOutbox';
import { noteCloudWriteSettled, noteSyncPendingCount, requestWorkspaceSync } from '@/lib/syncManager';
import { deleteOpsQuoteSnapshots } from '@/lib/opsStore';
import {
  forgetDeletedQuoteIds,
  isQuoteDeleted,
  isSessionDeleted,
  listDeletedQuoteIds,
  rememberDeletedQuoteIds,
  rememberSessionDelete,
} from '@/lib/quoteTombstones';
import { pickReviewFields, quoteReviewStatus, type QuoteReviewStatus } from '@/lib/quoteReview';

export type SavedQuote = {
  id: string;
  savedAt: string;
  leadKey: string;
  leadName?: string;
  referenceNumber?: string;
  title: string;
  vesselType: string;
  eventType: string;
  guestCount: string;
  eventDate: string;
  grandTotal: number;
  step: number;
  data: Record<string, unknown>;
  lead: QuoteLead | null;
  proposalId?: string;
  /** pending = not yet approved or disapproved */
  reviewStatus?: QuoteReviewStatus;
  reviewedAt?: string;
  updatedAt?: string;
  /** Monotonic local edit counter. Higher wins over an older cloud copy. */
  syncRevision?: number;
  /** UTC timestamp of the local edit that produced syncRevision. */
  syncUpdatedAt?: string;
  /** Line prices and totals frozen at save. Review links do not recalculate these. */
  costSnapshot?: import('@/lib/costSheet').FrozenCostSnapshot | null;
  /** Upper guest count for list rows that do not include the form body. */
  guestCountHigh?: string;
};

const STORAGE_KEY = 'nexus_saved_quotes';
const PENDING_GENERATE_KEY = 'nexus_pending_generate';
const EVENT = 'nexus:saved-quotes-updated';
const STORE = WORKSPACE_STORES.savedQuotes;

let memory: SavedQuote[] | null = null;
let hydratePromise: Promise<void> | null = null;

function sortQuotes(list: SavedQuote[]): SavedQuote[] {
  return [...list].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

function readLocal(): SavedQuote[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as SavedQuote[]) : [];
    return Array.isArray(list) ? list.filter((q) => q && q.id) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: SavedQuote[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return;
  } catch {
    /* quota — drop bulky form snapshots and keep the list visible */
  }
  try {
    const slim = list.map(({ data: _data, ...rest }) => ({ ...rest, data: {} }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  } catch {
    /* IndexedDB + memory still hold the real rows */
  }
}

function emit() {
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* ignore */
  }
}

function revisionOf(row?: { syncRevision?: number } | null): number | null {
  if (!row || row.syncRevision == null) return null;
  const value = Number(row.syncRevision);
  return Number.isFinite(value) ? value : null;
}

function rowHasData(row: { data?: Record<string, unknown> | null }): boolean {
  return Boolean(row.data && Object.keys(row.data).length);
}

/** V2's title must not keep V1's package lines. */
function dataMatchesRow(row: { title?: string }, data: Record<string, unknown>): boolean {
  const version = String(data.quoteVersion || '').trim();
  if (!version) return true;
  const title = String(row.title || '');
  if (!title || !/\bV\d+\b/i.test(title)) return true;
  return title.toUpperCase().includes(version.toUpperCase());
}

export function mergeQuotePair(prev: SavedQuote, next: SavedQuote): SavedQuote {
  const base = openedQuoteBody(prev, next);
  const other = base === next ? prev : next;
  const baseData = rowHasData(base) ? base.data : undefined;
  const otherData = rowHasData(other) ? other.data : undefined;
  let data = baseData || base.data;
  const tookOtherData = Boolean(!baseData && otherData && dataMatchesRow(base, otherData));
  if (tookOtherData && otherData) data = otherData;
  const review = pickReviewFields(prev, next);
  const costSnapshot = base.costSnapshot?.lines?.length
    ? base.costSnapshot
    : tookOtherData
      ? other.costSnapshot
      : base.costSnapshot;
  return {
    ...base,
    data,
    costSnapshot,
    guestCountHigh: base.guestCountHigh || other.guestCountHigh,
    reviewStatus: review.reviewStatus,
    reviewedAt: review.reviewedAt,
  };
}

export function mergeQuotes(...groups: SavedQuote[][]): SavedQuote[] {
  const map = new Map<string, SavedQuote>();
  for (const group of groups) {
    for (const q of group) {
      if (!q?.id) continue;
      const prev = map.get(q.id);
      map.set(q.id, prev ? mergeQuotePair(prev, q) : { ...q, reviewStatus: quoteReviewStatus(q) });
    }
  }
  return sortQuotes([...map.values()]);
}

function setMemory(list: SavedQuote[]) {
  memory = sortQuotes(list);
  writeLocal(memory);
  emit();
}

function ensureMemory(): SavedQuote[] {
  if (memory) return memory;
  memory = sortQuotes(readLocal());
  return memory;
}

export function listSavedQuotes(): SavedQuote[] {
  return ensureMemory().filter((q) => !isQuoteDeleted(q.id));
}

export function getSavedQuote(id: string): SavedQuote | null {
  if (!id || isQuoteDeleted(id)) return null;
  return ensureMemory().find((q) => q.id === id) || readLocal().find((q) => q.id === id) || null;
}

export function upsertSavedQuote(
  input: Omit<SavedQuote, 'savedAt'> & { savedAt?: string },
): SavedQuote {
  const prev = getSavedQuote(input.id);
  const reviewStatus = input.reviewStatus
    ? quoteReviewStatus(input)
    : prev
      ? quoteReviewStatus(prev)
      : 'pending';
  const priorRevision = revisionOf(prev) ?? 0;
  const next: SavedQuote = {
    ...input,
    savedAt: input.savedAt || new Date().toISOString(),
    reviewStatus,
    reviewedAt: input.reviewedAt ?? prev?.reviewedAt,
    syncRevision: priorRevision + 1,
    syncUpdatedAt: new Date().toISOString(),
  };
  forgetDeletedQuoteIds([next.id]);
  const list = ensureMemory().filter((q) => q.id !== next.id);
  list.unshift(next);
  setMemory(list);
  void workspacePut(STORE, next);
  return next;
}

export async function setQuoteReviewStatus(
  id: string,
  status: QuoteReviewStatus,
): Promise<SavedQuote | null> {
  const current = getSavedQuote(id) || (await getSavedQuoteAsync(id));
  if (!current) return null;
  return persistSavedQuote({
    ...current,
    savedAt: current.savedAt,
    reviewStatus: status,
    reviewedAt: new Date().toISOString(),
  });
}

function stampFromServer(next: SavedQuote, saved: SavedQuote | null): SavedQuote {
  if (!saved) return next;
  return {
    ...next,
    updatedAt: saved.updatedAt || next.updatedAt,
    syncRevision: saved.syncRevision ?? next.syncRevision,
    syncUpdatedAt: saved.syncUpdatedAt || next.syncUpdatedAt,
  };
}

async function rememberStamped(next: SavedQuote): Promise<void> {
  const list = ensureMemory().map((row) => (row.id === next.id ? next : row));
  setMemory(list);
  await workspacePut(STORE, next);
}

/** Fetch once when this browser has no server time, then keep or stop. */
async function baselineForSave(
  input: Omit<SavedQuote, 'savedAt'> & { savedAt?: string },
): Promise<Omit<SavedQuote, 'savedAt'> & { savedAt?: string }> {
  if (input.updatedAt) return input;
  let remote: SavedQuote | null = null;
  try {
    remote = await cloudGetQuote(input.id);
  } catch {
    return input;
  }
  const plan = planQuoteSave({
    remote,
    localUpdatedAt: input.updatedAt,
    localRevision: input.syncRevision,
    draft: input.data,
  });
  if (plan === 'conflict' && remote?.id) {
    forgetDeletedQuoteIds([remote.id]);
    installQuote(remote);
    await workspacePut(STORE, remote).catch(() => {});
    throw new QuoteStaleConflict();
  }
  if (remote?.updatedAt && (plan === 'adopt-and-save' || plan === 'save')) {
    return {
      ...input,
      updatedAt: remote.updatedAt,
      syncRevision: remote.syncRevision ?? input.syncRevision,
      syncUpdatedAt: remote.syncUpdatedAt || input.syncUpdatedAt,
    };
  }
  return input;
}

export async function persistSavedQuote(
  input: Omit<SavedQuote, 'savedAt'> & { savedAt?: string },
): Promise<SavedQuote> {
  const prepared = await baselineForSave(input);
  return writeSavedQuote(prepared, true);
}

async function writeSavedQuote(
  input: Omit<SavedQuote, 'savedAt'> & { savedAt?: string },
  allowStaleRetry: boolean,
): Promise<SavedQuote> {
  let next = upsertSavedQuote(input);
  await workspacePut(STORE, next);
  try {
    const saved = await cloudPutQuote(next, { restoreDeleted: true });
    next = stampFromServer(next, saved);
    await rememberStamped(next);
    await dequeueSyncOutbox('quote', next.id);
    void noteCloudWriteSettled();
  } catch (err) {
    if (isQuoteStaleConflict(err)) {
      const remote = await cloudGetQuote(next.id);
      const plan = planQuoteSave({
        remote,
        localUpdatedAt: next.updatedAt,
        localRevision: next.syncRevision,
        draft: next.data,
      });
      if (allowStaleRetry && plan === 'adopt-and-save' && remote?.updatedAt) {
        return writeSavedQuote(
          {
            ...next,
            updatedAt: remote.updatedAt,
            syncRevision: remote.syncRevision ?? next.syncRevision,
            syncUpdatedAt: remote.syncUpdatedAt || next.syncUpdatedAt,
          },
          false,
        );
      }
      if (remote?.id) {
        forgetDeletedQuoteIds([remote.id]);
        installQuote(remote);
        await workspacePut(STORE, remote).catch(() => {
          /* the form can still render the server copy from memory */
        });
      }
      throw err;
    }
    if (isQuoteDeletedConflict(err)) {
      await discardDeletedQuote(next.id);
      throw err;
    }
    await enqueueSyncOutbox('quote', next.id, err instanceof Error ? err.message : String(err), {
      revision: next.syncRevision,
      updatedAt: next.syncUpdatedAt,
    });
    void noteSyncPendingCount();
    void requestWorkspaceSync('manual');
    const wrapped = err instanceof Error ? err : new Error(String(err));
    (wrapped as Error & { localSaved?: boolean }).localSaved = true;
    throw wrapped;
  }
  return next;
}

export async function ingestRemoteQuotes(rows: SavedQuote[]): Promise<void> {
  if (!rows.length) return;
  const keep = rows.filter((q) => q?.id && !isSessionDeleted(q.id));
  const sessionDropped = rows.filter((q) => q?.id && isSessionDeleted(q.id));
  for (const row of sessionDropped) {
    void cloudDeleteQuote(row.id).catch(() => {
      /* retry on next sync */
    });
  }
  forgetDeletedQuoteIds(keep.map((row) => row.id));
  if (!keep.length) return;
  const merged = mergeQuotes(
    ensureMemory().filter((q) => !isSessionDeleted(q.id)),
    keep,
  );
  setMemory(merged);
  try {
    await workspacePutAll(STORE, merged);
  } catch {
    /* memory copy remains */
  }
}

export type DeleteSavedQuoteOpts = {
  extraIds?: Array<string | undefined | null>;
  quoteId?: string;
  referenceNumber?: string;
};

/** Drop a quote the server already deleted. Does not PUT or DELETE again. */
export async function discardDeletedQuote(id: string): Promise<void> {
  const qid = String(id || '').trim();
  if (!qid) return;
  rememberDeletedQuoteIds([qid]);
  const list = ensureMemory().filter((q) => q.id !== qid);
  setMemory(list);
  try {
    await workspaceDelete(STORE, qid);
  } catch {
    /* memory already dropped the row */
  }
  try {
    await dequeueSyncOutbox('quote', qid);
    await dequeueSyncOutbox('quote-delete', qid);
  } catch {
    /* tombstone still blocks the next upload */
  }
}

export async function deleteSavedQuote(id: string, opts?: DeleteSavedQuoteOpts): Promise<boolean> {
  const ids = [
    ...new Set(
      [id, opts?.quoteId, ...(opts?.extraIds || [])]
        .map((value) => String(value || '').trim())
        .filter(Boolean),
    ),
  ];
  if (!ids.length) return false;
  rememberSessionDelete(ids);
  rememberDeletedQuoteIds(ids);
  const list = ensureMemory().filter((q) => !ids.includes(q.id));
  setMemory(list);
  await Promise.all(
    ids.map(async (qid) => {
      try {
        await workspaceDelete(STORE, qid);
      } catch {
        /* memory already dropped the row */
      }
    }),
  );
  await deleteOpsQuoteSnapshots(ids, { referenceNumber: opts?.referenceNumber });
  await Promise.all(
    ids.map(async (qid) => {
      try {
        await cloudDeleteQuote(qid);
        await dequeueSyncOutbox('quote-delete', qid);
        await dequeueSyncOutbox('quote', qid);
      } catch {
        await enqueueSyncOutbox('quote-delete', qid);
      }
    }),
  );
  void noteSyncPendingCount();
  return true;
}

export async function clearAllSavedQuotes(): Promise<void> {
  rememberDeletedQuoteIds(ensureMemory().map((q) => q.id));
  try {
    await cloudClearQuotes();
  } catch {
    /* still wipe the local copy */
  }
  hydratePromise = null;
  memory = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(PENDING_GENERATE_KEY);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(PENDING_GENERATE_KEY);
  } catch {
    /* ignore */
  }
  await workspaceClear(STORE);
  emit();
}

export function subscribeSavedQuotes(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export function markPendingGenerate(id: string) {
  try {
    sessionStorage.setItem(PENDING_GENERATE_KEY, id);
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(PENDING_GENERATE_KEY);
  } catch {
    /* ignore */
  }
}

export function consumePendingGenerate(): string | null {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(PENDING_GENERATE_KEY);
    if (id) sessionStorage.removeItem(PENDING_GENERATE_KEY);
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(PENDING_GENERATE_KEY);
  } catch {
    /* ignore */
  }
  return id;
}

export function peekPendingGenerate(): string | null {
  try {
    return sessionStorage.getItem(PENDING_GENERATE_KEY);
  } catch {
    return null;
  }
}

export function savedQuoteSharePath(id: string): string {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const base = (env?.BASE_URL || '/').replace(/\/$/, '');
  return `${base}/saved-quotes/${encodeURIComponent(id)}`;
}

/** True for `/saved-quotes/:id` share/review URLs — not the Saved Quotes list. */
export function isSavedQuoteReviewPath(pathname: string): boolean {
  const path = String(pathname || '').split('?')[0].replace(/\/+$/, '') || '/';
  return /^\/saved-quotes\/[^/]+$/.test(path);
}

const PUBLIC_QUOTE_ORIGIN = 'https://weott-quote-builder.onrender.com';

function quoteShareOrigin(): string {
  const desktopFlag =
    (import.meta as ImportMeta & { env?: { VITE_DESKTOP?: string } }).env?.VITE_DESKTOP === '1' ||
    (typeof window !== 'undefined' &&
      (window as Window & { __WEOTT_DESKTOP__?: boolean }).__WEOTT_DESKTOP__ === true);
  if (desktopFlag) return PUBLIC_QUOTE_ORIGIN;
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

export function savedQuoteShareUrl(id: string): string {
  const origin = quoteShareOrigin();
  if (!origin) return savedQuoteSharePath(id);
  return `${origin}${savedQuoteSharePath(id)}`;
}

export function savedQuoteIsCostView(search?: string): boolean {
  const q = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  return new URLSearchParams(q).get('view') === 'cost';
}

/**
 * The body to show for one saved id.
 * The server body wins when it is newer, or when the local copy has no updatedAt.
 * A newer unsynced edit (higher revision and a later sync time) is kept.
 */
export function openedQuoteBody<
  T extends {
    updatedAt?: string;
    syncRevision?: number;
    syncUpdatedAt?: string;
  },
>(local: T | null, remote: T): T {
  if (!local) return remote;
  const remoteAt = remote.updatedAt || '';
  const localAt = local.updatedAt || '';
  const localRev = revisionOf(local);
  const remoteRev = revisionOf(remote);
  const localDirty =
    localRev != null &&
    remoteRev != null &&
    localRev > remoteRev &&
    (local.syncUpdatedAt || '') > remoteAt;
  if (!localDirty && (!localAt || !remoteAt || remoteAt >= localAt)) return remote;
  return local;
}

function installQuote(quote: SavedQuote) {
  const list = ensureMemory().filter((row) => row.id !== quote.id);
  list.unshift(quote);
  setMemory(list);
}

export async function getSavedQuoteAsync(id: string): Promise<SavedQuote | null> {
  if (!id || isSessionDeleted(id)) return null;
  let local = getSavedQuote(id);
  if (!local?.data || !Object.keys(local.data).length) {
    try {
      const row = await workspaceGet<SavedQuote>(STORE, id);
      if (row?.data && Object.keys(row.data).length) {
        setMemory(mergeQuotes(ensureMemory(), [row]));
        local = getSavedQuote(id);
      }
    } catch {
      /* fall through to the shared workspace */
    }
  }
  try {
    const remote = await cloudGetQuote(id);
    if (remote?.id) {
      const chosen = openedQuoteBody(local, remote);
      if (chosen === remote) {
        forgetDeletedQuoteIds([remote.id]);
        installQuote(remote);
        void workspacePut(STORE, remote).catch(() => {
          /* the review page can still render from memory */
        });
        return remote;
      }
    }
  } catch {
    /* engine offline */
  }
  if (isQuoteDeleted(id)) return null;
  return local;
}

export async function hydrateSavedQuotesDb(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    let fromDb: SavedQuote[] = [];
    try {
      fromDb = await workspaceGetAll<SavedQuote>(STORE);
    } catch {
      fromDb = [];
    }
    const merged = mergeQuotes(fromDb, readLocal(), ensureMemory()).filter(
      (q) => !isQuoteDeleted(q.id),
    );
    memory = merged;
    writeLocal(merged);
    const dbIds = new Set(fromDb.map((q) => q.id));
    for (const row of fromDb) {
      if (!isQuoteDeleted(row.id)) continue;
      try {
        await workspaceDelete(STORE, row.id);
      } catch {
        /* keep filtering on read */
      }
    }
    const missing = merged.filter((q) => !dbIds.has(q.id));
    for (const q of missing) {
      try {
        await workspacePut(STORE, q);
      } catch {
        /* keep memory copy */
      }
    }
    emit();
  })().finally(() => {
    /* allow a later refresh after a save */
    window.setTimeout(() => {
      hydratePromise = null;
    }, 0);
  });
  return hydratePromise;
}
