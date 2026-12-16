/**
 * Decisions for the workspace poller.
 * The signed-in tab reconciles summaries and writes the catalog only when it changed.
 */

export const CLOUD_REFRESH_MS = 3 * 60 * 1000;

export type CatalogPushMark = {
  catalogBuiltAt: string;
  hash: string;
};

export type QuoteSyncRow = {
  id: string;
  savedAt?: string;
  reviewedAt?: string;
  updatedAt?: string;
  data?: Record<string, unknown> | null;
  syncRevision?: number;
  syncUpdatedAt?: string;
};

function revisionOf(row?: { syncRevision?: number } | null): number | null {
  if (!row || row.syncRevision == null) return null;
  const value = Number(row.syncRevision);
  return Number.isFinite(value) ? value : null;
}

export type QuoteSyncAction = 'upload' | 'fetch' | 'keep' | 'drop-remote';

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

/** Stable hash of the catalog document. Key order does not change the result. */
export function catalogPayloadHash(payload: unknown): string {
  const text = stableStringify(payload);
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

export function catalogPushMark(input: {
  catalogBuiltAt?: string;
  payload: unknown;
}): CatalogPushMark {
  return {
    catalogBuiltAt: String(input.catalogBuiltAt || ''),
    hash: catalogPayloadHash(input.payload),
  };
}

/** PUT /workspace/catalog only when the build time or the payload hash changed. */
export function shouldPushCatalog(prev: CatalogPushMark | null, next: CatalogPushMark): boolean {
  if (!prev) return true;
  return prev.catalogBuiltAt !== next.catalogBuiltAt || prev.hash !== next.hash;
}

/**
 * Summary reconcile. A newer server updatedAt is fetched even when this
 * device already has form data. Upload only when the local edit is newer.
 * drop-remote runs only for a delete made in this session.
 */
export function planQuoteSync(args: {
  local?: QuoteSyncRow | null;
  remote?: QuoteSyncRow | null;
  deleted: boolean;
  /** True only when this browser deleted the id during the current page session. */
  deletedThisSession?: boolean;
}): QuoteSyncAction {
  const local = args.local || null;
  const remote = args.remote || null;
  if (args.deleted && args.deletedThisSession) return remote ? 'drop-remote' : 'keep';
  if (args.deleted && !args.deletedThisSession) return remote ? 'fetch' : 'keep';
  if (local && !remote) return 'upload';
  if (!local && remote) return 'fetch';
  if (!local || !remote) return 'keep';
  const localAt = local.updatedAt || '';
  const remoteAt = remote.updatedAt || '';
  if (remoteAt && remoteAt !== localAt) return remoteAt > localAt ? 'fetch' : 'upload';
  const localRev = revisionOf(local);
  const remoteRev = revisionOf(remote);
  if (localRev != null && remoteRev != null && localRev !== remoteRev) {
    return localRev > remoteRev ? 'upload' : 'fetch';
  }
  const localSave = local.savedAt || '';
  const remoteSave = remote.savedAt || '';
  if (localSave && remoteSave && localSave !== remoteSave) return localSave > remoteSave ? 'upload' : 'fetch';
  return 'keep';
}

export type QuoteSavePlan = 'insert' | 'save' | 'adopt-and-save' | 'conflict';

/**
 * What to do before PUT. A missing or older baseline fetches the server row.
 * Unsaved form edits against a newer server row stop. The same document
 * adopts the server time and continues.
 */
function finiteRevision(value: unknown): number | null {
  if (typeof value === 'boolean' || value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function planQuoteSave(args: {
  remote: { updatedAt?: string; data?: Record<string, unknown> | null; syncRevision?: number | null } | null;
  localUpdatedAt?: string;
  localRevision?: number | null;
  draft: Record<string, unknown> | null;
}): QuoteSavePlan {
  if (!args.remote) return 'insert';
  const remoteRev = finiteRevision(args.remote.syncRevision);
  const localRev = finiteRevision(args.localRevision);
  if (remoteRev != null && localRev != null && remoteRev === localRev) return 'save';
  const remoteAt = Date.parse(args.remote.updatedAt || '');
  const localAt = Date.parse(args.localUpdatedAt || '');
  const behind =
    !args.localUpdatedAt ||
    (Number.isFinite(remoteAt) && (!Number.isFinite(localAt) || localAt < remoteAt));
  if (!behind) return 'save';
  const remoteData = args.remote.data && Object.keys(args.remote.data).length ? args.remote.data : null;
  const draft = args.draft && Object.keys(args.draft).length ? args.draft : null;
  if (remoteData && draft && stableStringify(remoteData) === stableStringify(draft)) return 'adopt-and-save';
  if (!remoteData && !draft) return 'adopt-and-save';
  return 'conflict';
}

/** Shown when a save is refused because the server row is newer than this screen. */
export function serverNewerNotice(remote: { updatedAt?: string; leadName?: string } | null): {
  title: string;
  description: string;
} {
  const parsed = Date.parse(remote?.updatedAt || '');
  const when = Number.isFinite(parsed)
    ? new Date(parsed).toLocaleString('en-GB', { timeZone: 'UTC', hour12: false })
    : '';
  const who = remote?.leadName ? ` for ${remote.leadName}` : '';
  const whenBit = when ? ` at ${when} UTC` : '';
  return {
    title: 'The server copy is newer',
    description: `The server copy${who} was saved${whenBit}, later than this screen. This screen now shows the server copy. Review it, then save again.`,
  };
}

export function intervalSkippedWhileHidden(visibility: string): boolean {
  return visibility === 'hidden';
}

export function isWakeReason(reason: string): boolean {
  return reason === 'focus' || reason === 'visibility' || reason === 'pageshow' || reason === 'online';
}

/** Focus/visibility/online must not start a second run on top of the steady tick. */
export function wakeOverlapsTick(
  lastStartedAt: number,
  now: number,
  intervalMs = CLOUD_REFRESH_MS,
): boolean {
  return lastStartedAt > 0 && now - lastStartedAt < intervalMs;
}

/** Sheet/catalog pull rides the workspace scheduler, not its own timer. */
export function refreshesWorkbook(reason: string): boolean {
  return (
    reason === 'startup' ||
    reason === 'interval' ||
    reason === 'online' ||
    reason === 'focus' ||
    reason === 'visibility' ||
    reason === 'pageshow'
  );
}
