/**
 * Created Proposals — durable IndexedDB table inside nexus-workspace.
 * PDFs are too large for localStorage; they live only in this database.
 */
import {
  WORKSPACE_STORES,
  workspaceGet,
  workspaceGetAll,
  workspacePut,
  workspaceDelete,
  workspaceClear,
  copyLegacyIdbStore,
  workspaceMigrated,
  markWorkspaceMigrated,
} from '@/lib/nexusWorkspaceDb';
import { cloudDeleteProposal, cloudGetProposal, cloudPutProposal, cloudClearProposals } from '@/lib/workspaceCloud';
import { dequeueSyncOutbox, enqueueSyncOutbox } from '@/lib/syncOutbox';
import { noteCloudWriteSettled, noteSyncPendingCount, requestWorkspaceSync } from '@/lib/syncManager';
import { isLegacyEventVesselProposal } from '@/lib/proposalFilename';

export type GeneratedProposal = {
  id: string;
  createdAt: string;
  eventDate: string;
  title: string;
  filename?: string;
  vesselType: string;
  eventType: string;
  guestCount: string;
  grandTotal: number;
  pdfDataUrl: string;
  hasPdf?: boolean;
  leadName?: string;
  leadEmail?: string;
  leadCompany?: string;
  referenceNumber?: string;
  updatedAt?: string;
};

const STORE = WORKSPACE_STORES.proposals;
const PROPOSALS_EVENT = 'nexus:proposals-updated';
const LEGACY_LOCALSTORAGE_KEY = 'nexus_generated_proposals';
const LEGACY_IDB_NAME = 'nexus-proposals';
const NAME_SNAPSHOT_KEY = 'nexus.proposalNameSnapshot';
const JUST_GENERATED_KEY = 'nexus.proposalJustGenerated';

export type ProposalNameSnapshot = Omit<GeneratedProposal, 'pdfDataUrl'>;

function snapshotFrom(row: GeneratedProposal): ProposalNameSnapshot {
  const { pdfDataUrl: _pdf, ...name } = row;
  return { ...name, hasPdf: Boolean(row.pdfDataUrl) || Boolean(row.hasPdf) };
}

function sortNames(rows: ProposalNameSnapshot[]): ProposalNameSnapshot[] {
  return [...rows].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Names only, so Proposal Doc can list documents without reading PDF bodies. */
export function readProposalNameSnapshot(): ProposalNameSnapshot[] {
  try {
    const raw = localStorage.getItem(NAME_SNAPSHOT_KEY);
    const list = raw ? (JSON.parse(raw) as Array<ProposalNameSnapshot & { pdfDataUrl?: string }>) : [];
    if (!Array.isArray(list)) return [];
    return sortNames(
      list
        .filter((row) => row?.id && !isLegacyEventVesselProposal(row))
        .map(({ pdfDataUrl: _pdf, ...name }) => name),
    );
  } catch {
    return [];
  }
}

function writeProposalNameSnapshot(rows: ProposalNameSnapshot[]) {
  try {
    localStorage.setItem(NAME_SNAPSHOT_KEY, JSON.stringify(sortNames(rows).slice(0, 200)));
  } catch {
    /* quota — the page still loads names from the database */
  }
}

export function rememberProposalName(row: GeneratedProposal) {
  if (!row?.id || isLegacyEventVesselProposal(row)) return;
  const next = readProposalNameSnapshot().filter((item) => item.id !== row.id);
  next.push(snapshotFrom(row));
  writeProposalNameSnapshot(next);
}

export function forgetProposalName(id: string) {
  writeProposalNameSnapshot(readProposalNameSnapshot().filter((item) => item.id !== id));
}

export function replaceProposalNameSnapshot(rows: GeneratedProposal[]) {
  writeProposalNameSnapshot(rows.filter((row) => row?.id && !isLegacyEventVesselProposal(row)).map(snapshotFrom));
}

/** Adds names without dropping ones already saved. PDF bodies are never stored. */
export function mergeProposalNames(rows: Array<GeneratedProposal | ProposalNameSnapshot>) {
  const byId = new Map(readProposalNameSnapshot().map((row) => [row.id, row]));
  for (const row of rows) {
    if (!row?.id || isLegacyEventVesselProposal(row)) continue;
    const pdfDataUrl = 'pdfDataUrl' in row && row.pdfDataUrl ? String(row.pdfDataUrl) : '';
    byId.set(row.id, snapshotFrom({ ...row, pdfDataUrl }));
  }
  writeProposalNameSnapshot([...byId.values()]);
}

/** Set just before leaving Quote Builder, so Proposal Doc opens this preview once. */
export function markProposalJustGenerated(id: string) {
  try {
    sessionStorage.setItem(JUST_GENERATED_KEY, id);
  } catch {
    /* session storage can be blocked */
  }
}

export function consumeProposalJustGenerated(): string | null {
  try {
    const id = sessionStorage.getItem(JUST_GENERATED_KEY);
    if (id) sessionStorage.removeItem(JUST_GENERATED_KEY);
    return id || null;
  } catch {
    return null;
  }
}

function readLegacyLocal(): GeneratedProposal[] {
  try {
    const raw = localStorage.getItem(LEGACY_LOCALSTORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as GeneratedProposal[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

let migrated: Promise<void> | null = null;

async function workspacePutAllSafe(rows: GeneratedProposal[]) {
  for (const row of rows) {
    try {
      await workspacePut(STORE, row);
    } catch {
      /* one bad PDF must not block the rest */
    }
  }
}

async function ensureMigrated(): Promise<void> {
  if (migrated) return migrated;
  migrated = (async () => {
    const existing = await workspaceGetAll<GeneratedProposal>(STORE);
    const have = new Set(existing.map((p) => p.id));
    const fromIdb = await copyLegacyIdbStore<GeneratedProposal>({
      dbName: LEGACY_IDB_NAME,
      storeName: 'proposals',
      into: STORE,
    });
    const fromLs = readLegacyLocal();
    const incoming = [...fromIdb, ...fromLs].filter((p) => p?.id && !have.has(p.id));
    if (incoming.length) await workspacePutAllSafe(incoming);
    if (fromLs.length) {
      try {
        localStorage.removeItem(LEGACY_LOCALSTORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
    if (!workspaceMigrated()) markWorkspaceMigrated();
  })().catch((err) => {
    migrated = null;
    throw err;
  });
  return migrated;
}

export async function getProposal(id: string): Promise<GeneratedProposal | null> {
  if (!id) return null;
  await ensureMigrated();
  const local = await workspaceGet<GeneratedProposal>(STORE, id);
  if (local?.pdfDataUrl) return local;
  try {
    const remote = await cloudGetProposal(id);
    if (remote) {
      await workspacePut(STORE, remote);
      window.dispatchEvent(new Event(PROPOSALS_EVENT));
      return remote;
    }
  } catch {
    /* local row still usable for the card */
  }
  return local;
}

export async function loadProposals(): Promise<GeneratedProposal[]> {
  await ensureMigrated();
  const rows = await workspaceGetAll<GeneratedProposal>(STORE);
  const keep: GeneratedProposal[] = [];
  let purged = false;
  for (const row of rows) {
    if (isLegacyEventVesselProposal(row)) {
      await workspaceDelete(STORE, row.id);
      void cloudDeleteProposal(row.id).catch(() => {
        /* list hide still applies if the engine copy cannot be removed */
      });
      forgetProposalName(row.id);
      purged = true;
      continue;
    }
    keep.push(row);
  }
  if (purged) window.dispatchEvent(new Event(PROPOSALS_EVENT));
  keep.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  mergeProposalNames(keep);
  return keep;
}

export async function addProposal(proposal: GeneratedProposal): Promise<boolean> {
  try {
    await ensureMigrated();
    await workspacePut(STORE, proposal);
    rememberProposalName(proposal);
    window.dispatchEvent(new Event(PROPOSALS_EVENT));
    void cloudPutProposal(proposal)
      .then(async () => {
        await dequeueSyncOutbox('proposal', proposal.id);
        void noteCloudWriteSettled();
      })
      .catch(async (err: unknown) => {
        await enqueueSyncOutbox(
          'proposal',
          proposal.id,
          err instanceof Error ? err.message : String(err),
        );
        void noteSyncPendingCount();
        void requestWorkspaceSync('manual');
      });
    return true;
  } catch {
    return false;
  }
}

export function subscribeProposals(cb: () => void): () => void {
  window.addEventListener(PROPOSALS_EVENT, cb);
  return () => window.removeEventListener(PROPOSALS_EVENT, cb);
}

export async function deleteProposal(id: string): Promise<boolean> {
  try {
    await ensureMigrated();
    forgetProposalName(id);
    await workspaceDelete(STORE, id);
    window.dispatchEvent(new Event(PROPOSALS_EVENT));
    void cloudDeleteProposal(id)
      .then(async () => {
        await dequeueSyncOutbox('proposal-delete', id);
        await dequeueSyncOutbox('proposal', id);
        void noteSyncPendingCount();
      })
      .catch(async () => {
        await enqueueSyncOutbox('proposal-delete', id);
        void noteSyncPendingCount();
      });
    return true;
  } catch {
    return false;
  }
}

export async function clearAllProposals(): Promise<void> {
  await ensureMigrated();
  try {
    await cloudClearProposals();
  } catch {
    /* still wipe the local copy */
  }
  try {
    localStorage.removeItem(LEGACY_LOCALSTORAGE_KEY);
  } catch {
    /* ignore */
  }
  await workspaceClear(STORE);
  writeProposalNameSnapshot([]);
  window.dispatchEvent(new Event(PROPOSALS_EVENT));
}

export async function ingestRemoteProposals(rows: GeneratedProposal[]): Promise<void> {
  let changed = false;
  for (const row of rows) {
    if (!row?.id) continue;
    if (isLegacyEventVesselProposal(row)) {
      await workspaceDelete(STORE, row.id);
      void cloudDeleteProposal(row.id).catch(() => {
        /* ignore */
      });
      changed = true;
      continue;
    }
    const existing = await workspaceGet<GeneratedProposal>(STORE, row.id);
    const incomingHasPdf = Boolean(row.pdfDataUrl);
    const existingHasPdf = Boolean(existing?.pdfDataUrl);
    if (!existing) {
      rememberProposalName(row);
      await workspacePut(STORE, row);
      changed = true;
      continue;
    }
    if (incomingHasPdf && !existingHasPdf) {
      await workspacePut(STORE, { ...existing, ...row });
      changed = true;
      continue;
    }
    if ((row.createdAt || '') > (existing.createdAt || '')) {
      await workspacePut(
        STORE,
        incomingHasPdf || !existingHasPdf ? row : { ...row, pdfDataUrl: existing.pdfDataUrl },
      );
      changed = true;
    }
  }
  if (changed) window.dispatchEvent(new Event(PROPOSALS_EVENT));
}

export async function hydrateProposalsDb(): Promise<void> {
  await ensureMigrated();
  window.dispatchEvent(new Event(PROPOSALS_EVENT));
}
