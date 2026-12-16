import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ArrowRight, Check, HelpCircle, AlertTriangle, X, UserRound, Layers, Eye, Download, Share2 } from 'lucide-react';
import { VESSEL_TYPES, EVENT_TYPES, MENU_GROUPS, getStoredPreview } from '@/lib/formOptions';
import { ItineraryWatch } from '@/components/ItineraryWatch';
import { LeadReferenceCard } from '@/components/LeadReferenceCard';
import { ProposalTimingsCard } from '@/components/ProposalTimingsCard';
import { getQuoteLead, setQuoteLead, consumeQuoteBuilderStartStep, type QuoteLead } from '@/lib/quoteLeadStore';
import { leadFromSavedQuote, quoteFormPatch } from '@/lib/restoreSavedQuote';
import { loadQuoteNotesDraft, saveQuoteNotesDraft } from '@/lib/leadNotes';
import { consumeOpenQuoteDraftKey, loadQuoteDraft, quoteDraftKey, saveQuoteDraft } from '@/lib/quoteDraftStore';
import { consumeFreshQuoteBuilder } from '@/lib/quoteBuilderSession';
import {
  consumePendingGenerate,
  getSavedQuote,
  getSavedQuoteAsync,
  listSavedQuotes,
  peekPendingGenerate,
  persistSavedQuote,
  type SavedQuote,
} from '@/lib/savedQuotesStore';
import { isQuoteStaleConflict } from '@/lib/workspaceCloud';
import { serverNewerNotice } from '@/lib/workspaceTraffic';
import { QuoteShareButtons } from '@/components/QuoteShareButtons';
import { openQuoteShareWeb, type ShareChannel } from '@/lib/quoteShare';
import { NOTES_BLUE } from '@/components/LeadNotesTimeline';
import { proposalFileStem } from '@/lib/proposalFilename';
import {
  calcBaseCostBreakdown,
  calcFinancials,
  coerceApplyClientDiscount,
  CONTINGENCY_RATE,
  type BespokeLine,
} from '@/lib/quoteFinance';
import { reportFinanceQuietly } from '@/lib/financeCheck';
import {
  WEEKLY_PERIODS,
  DAY_PERIODS,
  GROUP_BRACKETS,
  QUOTE_VERSIONS,
  SECTION_META,
  acceptQuoteVersion,
  findSavedQuoteByVersion,
  quoteLeadKey,
  savedQuoteId,
  laterQuoteVersion,
  quoteVersionNumber,
  defaultSelectedLineIds,
  tablesForVessel,
} from '@/lib/quoteBuilderCatalog';
import { QuoteCostLines } from '@/components/QuoteCostLines';
import { CostSectionAccordion } from '@/components/CostSectionAccordion';
import { downloadCostSheetCsv, freezeCostSnapshot } from '@/lib/costSheet';
import { buildRateParts, fillRatePeriods } from '@/lib/costMotherLookup';
import {
  templatesForCategory,
  templateLabel,
  filterInserts,
  INSERT_PLACEMENT_RULES,
  PROPOSAL_INSERTS,
} from '@/lib/proposalAssets';
import { getCatalogRatesNote, subscribeCatalog } from '@/lib/catalogSync';
import { pullWorkbookToUx } from '@/lib/workbookSync';
import { resolveStaffContactFromInsertIds } from '@/lib/staffContacts';
import { formatPhoneDisplay } from '@/lib/phoneFormat';
import {
  buildItineraryProposalText,
  embarkationFromDeparture,
  returnFromDisembarkation,
} from '@/lib/proposalTimings';
import {
  prefillForQuoteVersion,
  PREFILL_INPUT_CLS,
  PREFILL_TOGGLE_CLS,
  PREFILL_CONFIRMED_CLS,
  PREFILL_CONFIRMED_SURFACE,
  PREFILL_BLUE_GLOW_CLS,
} from '@/lib/leadPrefill';
import { indexProposalTemplates, indexProposalInserts, resolveProposalTemplateFromForm } from '@/lib/proposalPrefill';
import { formatGbpPounds } from '@/lib/utils';
import { financialParityReport, costApprovalBlocked, clientTotalsFromWeott } from '@/lib/financialParity';
import {
  resolveSheetFinancialTargets,
  rateEventDateFromLead,
} from '@/lib/progressNotesFinance';
import { goldTargetsFromRef } from '@/lib/goldScenarioPlaybook';
import { displayQuoteKeyItems } from '@/lib/quoteKeyItems';
import { autoConfirmPrefillKeys, collectPrefillConfirmKeys } from '@/lib/prefillConfirm';
import { toastError, toastSuccess } from '@/lib/notify';
import { errorMessage as formatError } from '@/lib/errors';
import { hydrateLeadForm, useLeadPrefillHealer } from '@/pages/forms/useLeadPrefill';
import {
  approvalAdvanceMessage,
  LAST_CONTENT_STEP,
  STEPS,
  useQuoteWizardState,
} from '@/pages/forms/useQuoteWizardState';
import { runProposalGeneration } from '@/pages/forms/useProposalGeneration';
import {
  fieldLabelCls,
  FluidFillCircle,
  FormGroupedMenuSelect,
  FormMultiSelect,
  FormSelect,
  inputCls,
  sectionLabelCls,
} from '@/pages/forms/FormControls';

const SOURCE_TYPES = [
  'Build your event form',
  'Chatbot Form',
  'Form Submit (Sales)',
  'Emailed Us (Info)',
  'Emailed Us (Sales)',
  'Called Us',
  'Repeat Client',
  'Chat Service',
  'DMN',
  'Responded to Remarketing',
  'TagVenue',
  'TagVenue Outreach',
  'HireSpace',
  'HeadBox',
  'Booker Venue',
  'Event Agency',
  'Event Listing Platform',
  'Recommendation/referral',
  'Other',
  'Wedding Planner/Agent',
];

type FormData = {
  vesselType: string[];
  eventType: string;
  source: string;
  eventDate: string;
  dateFlexible: boolean;
  dateWindow: string;
  guestCount: string;
  guestCountHigh: string;
  bestTimeToCall: string;
  embarkation: string;
  departure: string;
  returnTime: string;
  disembarkation: string;
  menuType: string[];
  repeatClient: boolean;
  /** Repeat-client discount. Reduces the client pre-VAT price. Empty means none. */
  applyRepeatDiscount: boolean;
  repeatDiscountPercent: string;
  /** Discretionary discount. Off profit only. Does not change the client price. */
  applyClientDiscount: boolean;
  agentReferral: boolean;
  totalCost: string;
  /** False only after the base-cost box is typed. Saved so downloads do not treat the auto figure as a manual override. */
  baseCostAuto: boolean;
  /** Margin % override (e.g. 25). Empty = matrix / repeat / new default. */
  marginPercent: string;
  discountPercent: string;
  commissionPercent: string;
  /** Legacy upgrade labels — still merged into Cost Mother lines. */
  selectedUpgrades: string[];
  selectedLineIds: string[];
  bespokeLines: BespokeLine[];
  /** Quote Sheet amount overrides (gold / sheet formula drift). */
  lineAmountOverrides: Record<string, number>;
  weeklyPeriod: string;
  dayPeriod: string;
  groupBracket: string;
  noOfTables: string;
  keyItems: string;
  /** Frozen original enquiry from the lead sheet — never overwritten by form edits. */
  initialEnquiry: string;
  quoteVersion: string;
  /** corporate | wedding — drives template list only (manual pick). */
  proposalCategory: 'corporate' | 'wedding';
  /** Explicit stargtm template id — salesperson selects; no auto-pick. */
  templateId: string;
  requiresInserts: boolean;
  selectedInserts: string[];
  progressNotes: string;
  budget: string;
  packageWordingNotes: string;
  /** Editable proposal itinerary wording (auto from schedule; REP can tweak). */
  proposalTimingsNotes: string;
  /** When true, regenerating schedule overwrites proposalTimingsNotes. */
  proposalTimingsAuto: boolean;
  /** Cost cross-check before generate */
  costApproved: boolean;
};

const EMPTY_BESPOKE: BespokeLine[] = [1, 2, 3, 4].map((n) => ({
  id: `bespoke_${n}`,
  label: '',
  amount: 0,
  enabled: false,
}));

/**
 * The enquiry "Source" column is a free-text tag like
 * "Repeat Client 1, 2" or "Build your event form 1-3" — the trailing
 * numbers are spreadsheet artifacts, not part of the tag.
 */
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function moneySum(...vals: Array<number | undefined>): number {
  let total = 0;
  for (const v of vals) total += v ?? 0;
  return Math.round(total * 100) / 100;
}

function formatFinMoney(label: string, val: number): string {
  if (/WEOTT|Base Cost/i.test(label) || /guest/i.test(label)) return `£${val.toFixed(2)}`;
  return formatGbpPounds(val);
}

const INIT: FormData = {
  vesselType: [],
  eventType: '',
  source: '',
  eventDate: todayIso(),
  dateFlexible: false,
  dateWindow: '',
  guestCount: '',
  guestCountHigh: '',
  bestTimeToCall: '',
  embarkation: '11:45',
  departure: '12:00',
  returnTime: '17:45',
  disembarkation: '18:00',
  menuType: [],
  repeatClient: false,
  applyRepeatDiscount: false,
  repeatDiscountPercent: '',
  applyClientDiscount: false,
  agentReferral: false,
  totalCost: '',
  baseCostAuto: true,
  marginPercent: '',
  discountPercent: '',
  commissionPercent: '',
  selectedUpgrades: [],
  selectedLineIds: defaultSelectedLineIds([]),
  bespokeLines: EMPTY_BESPOKE,
  lineAmountOverrides: {},
  weeklyPeriod: '',
  dayPeriod: '',
  groupBracket: '',
  noOfTables: '',
  keyItems: '',
  initialEnquiry: '',
  quoteVersion: 'V1',
  proposalCategory: 'corporate',
  templateId: '',
  requiresInserts: false,
  selectedInserts: [],
  progressNotes: '',
  budget: '',
  packageWordingNotes: '',
  proposalTimingsNotes: '',
  proposalTimingsAuto: true,
  costApproved: false,
};

function formFromLead(lead: QuoteLead | null) {
  return hydrateLeadForm(lead, INIT, SOURCE_TYPES);
}

type GenerationStage = 'idle' | 'preparing' | 'sending' | 'generating' | 'done' | 'error';

const STAGE_META: Record<
  Exclude<GenerationStage, 'idle'>,
  { label: string; sub: string; color: string }
> = {
  preparing: {
    label: 'Validating event details',
    sub: 'Checking dates, guest count and schedule for consistency',
    color: '#8b5cf6',
  },
  sending: {
    label: 'Encrypting & transmitting',
    sub: 'Your quote is being sent over a secure connection',
    color: '#3b82f6',
  },
  generating: {
    label: 'Generating your PDF proposal',
    sub: 'Formatting pricing, upgrades and vessel details',
    color: '#e8b93f',
  },
  done: {
    label: 'Proposal ready',
    sub: 'Every figure has been verified — redirecting…',
    color: '#00e676',
  },
  error: {
    label: 'Something went wrong',
    sub: 'Your data is safe — nothing was lost',
    color: '#ef4444',
  },
};

/* Data-integrity checklist shown alongside the stage animation — each item
   lights up as its corresponding stage is reached, reassuring the user that
   nothing in their quote was dropped or corrupted along the way. */
const INTEGRITY_STEPS: { key: Exclude<GenerationStage, 'idle' | 'error'>; label: string }[] = [
  { key: 'preparing', label: 'Event details validated' },
  { key: 'sending', label: 'Data securely transmitted' },
  { key: 'generating', label: 'Pricing figures verified' },
  { key: 'done', label: 'Proposal saved & ready' },
];
const STAGE_ORDER: Exclude<GenerationStage, 'idle' | 'error'>[] = ['preparing', 'sending', 'generating', 'done'];
const STAGE_PERCENT: Record<GenerationStage, number> = {
  idle: 0,
  preparing: 22,
  sending: 48,
  generating: 78,
  done: 100,
  error: 0,
};

export function Forms() {
  const [, navigate] = useLocation();
  const freshStartRef = useRef(consumeFreshQuoteBuilder());
  const pendingQuote = (() => {
    if (freshStartRef.current) return null;
    const id = peekPendingGenerate();
    return id ? getSavedQuote(id) : null;
  })();
  const pendingGenerateIdRef = useRef<string | null>(peekPendingGenerate());
  const fromSavedGenerateRef = useRef(Boolean(pendingGenerateIdRef.current));
  const startStepRef = useRef(consumeQuoteBuilderStartStep());
  const openAtEventCoreRef = useRef(startStepRef.current === 1);
  const [versionField, setVersionField] = useState('V1');
  const { step, setStep, goTo, goBack, goForward } = useQuoteWizardState(() => {
    if (startStepRef.current) return startStepRef.current;
    if (openAtEventCoreRef.current) return 1;
    return pendingQuote?.step && pendingQuote.step >= 1 ? pendingQuote.step : 1;
  });
  const openedLead = freshStartRef.current
    ? null
    : pendingQuote
      ? leadFromSavedQuote(pendingQuote)
      : getQuoteLead();
  const [quoteLead] = useState<QuoteLead | null>(() => openedLead);
  const [leadInit] = useState(() => formFromLead(openedLead));
  const leadNotesKey = quoteLeadKey({
    referenceNumber: quoteLead?.referenceNumber,
    email: quoteLead?.email,
    id: quoteLead?.id,
    fallbackKey: pendingQuote?.leadKey,
  });
  const [data, setData] = useState<FormData>(() => {
    if (freshStartRef.current) return { ...INIT };
    if (pendingQuote) {
      return fillRatePeriods({
        ...INIT,
        ...(quoteFormPatch(pendingQuote) as FormData),
        ...(fromSavedGenerateRef.current ? { costApproved: true } : {}),
      });
    }
    const d = leadInit.data as FormData;
    const draft = loadQuoteNotesDraft(leadNotesKey || 'unsaved');
    return fillRatePeriods({
      ...d,
      keyItems: d.keyItems || draft?.keyItems || '',
      progressNotes: d.progressNotes || draft?.progressNotes || '',
      proposalTimingsNotes: d.proposalTimingsNotes || buildItineraryProposalText(d),
      proposalTimingsAuto: d.proposalTimingsAuto !== false,
    });
  });
  const [prefilledKeys, setPrefilledKeys] = useState<Set<string>>(
    () => new Set(leadInit.prefilledKeys),
  );
  const [prefilledLineIds, setPrefilledLineIds] = useState<Set<string>>(
    () => new Set(leadInit.prefilledLineIds),
  );
  const [confirmedKeys, setConfirmedKeys] = useState<Set<string>>(() => {
    if (!fromSavedGenerateRef.current) return new Set();
    const saved = { ...INIT, ...((pendingQuote?.data as FormData) || {}) };
    return autoConfirmPrefillKeys({
      prefilledKeys: leadInit.prefilledKeys,
      requiresInserts: saved.requiresInserts,
      selectedInserts: saved.selectedInserts,
    });
  });
  const [lowConfidenceKeys, setLowConfidenceKeys] = useState<Set<string>>(
    () => new Set(leadInit.lowConfidenceKeys || []),
  );
  const [ambiguousFields] = useState<Set<string>>(
    () => new Set(leadInit.ambiguousFields || []),
  );

  const applyQuoteVersion = (quoteVersion: string) => {
    const saved = findSavedQuoteByVersion(listSavedQuotes(), leadNotesKey, quoteVersion);
    if (saved?.data && Object.keys(saved.data).length) {
    setVersionField(quoteVersion);
    setData((prev) => ({
      ...prev,
      ...(coerceApplyClientDiscount(saved.data as Record<string, unknown>) as Partial<FormData>),
      quoteVersion,
      costApproved: false,
    }));
    return;
  }
    const patch = quoteLead
      ? prefillForQuoteVersion(quoteLead, data, quoteVersion)
      : { data: { quoteVersion }, prefilledKeys: ['quoteVersion'] as string[] };
    setPrefilledKeys((prev) => {
      const next = new Set(prev);
      for (const k of patch.prefilledKeys || []) next.add(k);
      return next;
    });
    if (patch.prefilledLineIds?.length) {
      setPrefilledLineIds((prev) => {
        const next = new Set(prev);
        for (const id of patch.prefilledLineIds || []) next.add(id);
        return next;
      });
    }
    setVersionField(quoteVersion);
    setData((prev) => ({
      ...prev,
      ...patch.data,
      costApproved: false,
    }));
  };

  const stepQuoteVersion = (delta: number) => {
    const current = quoteVersionNumber(data.quoteVersion) ?? quoteVersionNumber(versionField);
    const base = current ?? (delta > 0 ? 0 : 1);
    const next = Math.max(1, base + delta);
    applyQuoteVersion(`V${next}`);
  };
  const [expandedDropdowns, setExpandedDropdowns] = useState<Set<string>>(() => new Set());
  const [showAllTemplates, setShowAllTemplates] = useState(false);
  const [showAllInsertsPanel, setShowAllInsertsPanel] = useState(false);
  const templateManualRef = useRef(
    Boolean(pendingGenerateIdRef.current) ||
      Boolean((pendingQuote?.data as FormData | undefined)?.templateId),
  );
  const [previewField, setPreviewField] = useState<string | null>(null);
  const [previewOption, setPreviewOption] = useState<string | null>(null);
  const [stage, setStage] = useState<GenerationStage>('idle');
  const [genPercent, setGenPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  // Base Cost stays auto-prefilled from the vessel/menu/guests/upgrades
  // formula until the user types their own figure into the field — then it
  // stops overwriting them until they explicitly ask to resync.
  const baseCostAuto = data.baseCostAuto !== false;
  const [ratesNote, setRatesNote] = useState<string>('');
  const [catalogEpoch, setCatalogEpoch] = useState(0);
  const [quoteDetailsOpen, setQuoteDetailsOpen] = useState(false);
  const [step6ShareOpen, setStep6ShareOpen] = useState(false);
  const [step6ShareQuote, setStep6ShareQuote] = useState<SavedQuote | null>(null);
  const [step6ShareCopied, setStep6ShareCopied] = useState(false);
  const [step6Sharing, setStep6Sharing] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(true);
  const [draftReady, setDraftReady] = useState(false);
  const [eventCorePage, setEventCorePage] = useState(0);
  const [costSectionIndex, setCostSectionIndex] = useState(0);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setVersionField(data.quoteVersion || 'V1');
  }, [data.quoteVersion]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [step, eventCorePage, costSectionIndex]);

  useEffect(() => {
    if (step === 3) setIsNotesOpen(true);
  }, [step]);

  useEffect(() => {
    if (stage === 'idle') {
      setGenPercent(0);
      return;
    }
    if (stage === 'error') return;
    const id = window.setInterval(() => {
      setGenPercent((p) => {
        if (stage === 'done') return Math.min(100, p + 8);
        const cap = stage === 'generating' ? 92 : STAGE_PERCENT[stage];
        if (p >= cap) return p;
        return Math.min(cap, p + (stage === 'generating' ? 0.45 : 2.4));
      });
    }, 40);
    return () => window.clearInterval(id);
  }, [stage]);

  useLeadPrefillHealer({
    data,
    setData,
    setPrefilledKeys,
    setPrefilledLineIds,
    setLowConfidenceKeys,
  });


  useEffect(() => {
    saveQuoteNotesDraft(leadNotesKey, {
      keyItems: data.keyItems,
      progressNotes: data.progressNotes,
    });
  }, [leadNotesKey, data.keyItems, data.progressNotes]);

  useEffect(() => {
    let cancelled = false;
    if (freshStartRef.current) {
      setDraftReady(true);
      return;
    }
    const pendingId = peekPendingGenerate();
    const openDraftKey = consumeOpenQuoteDraftKey();
    const version =
      (pendingQuote?.data as FormData | undefined)?.quoteVersion || data.quoteVersion || 'V1';
    const hydrate = pendingId
      ? getSavedQuoteAsync(pendingId).then((row) => {
          if (cancelled || !row) return;
          const patched = quoteFormPatch(row);
          if (!Object.keys(patched).length) return;
          setData(
            fillRatePeriods({
              ...INIT,
              ...(patched as FormData),
              ...(fromSavedGenerateRef.current ? { costApproved: true } : {}),
            }),
          );
        })
      : loadQuoteDraft<FormData>(openDraftKey || quoteDraftKey(leadNotesKey, version)).then(async (draft) => {
          const row =
            draft ||
            (version === 'V1' && !openDraftKey ? await loadQuoteDraft<FormData>(leadNotesKey) : null);
          if (cancelled || !row) return;
          const draftData = row.data;
          if (cancelled) return;
          if (draftData) {
            const leadForm = leadInit.data as FormData;
            const incoming = coerceApplyClientDiscount(draftData as unknown as Record<string, unknown>) as FormData;
            setData(
              fillRatePeriods({
                ...leadForm,
                ...incoming,
                eventDate: draftData.eventDate || leadForm.eventDate,
                departure: draftData.departure || leadForm.departure,
                embarkation: draftData.embarkation || leadForm.embarkation,
                vesselType:
                  draftData.vesselType && draftData.vesselType.length
                    ? draftData.vesselType
                    : leadForm.vesselType,
                weeklyPeriod: draftData.weeklyPeriod || leadForm.weeklyPeriod,
                dayPeriod: draftData.dayPeriod || leadForm.dayPeriod,
                groupBracket: draftData.groupBracket || leadForm.groupBracket,
                initialEnquiry: draftData.initialEnquiry || String(leadForm.initialEnquiry || ''),
                progressNotes: draftData.progressNotes || String(leadForm.progressNotes || ''),
                keyItems: draftData.keyItems || String(leadForm.keyItems || ''),
              }),
            );
            if (
              !openAtEventCoreRef.current &&
              Number(row.step) >= 1 &&
              Number(row.step) <= LAST_CONTENT_STEP
            ) {
              setStep(startStepRef.current || row.step);
            }
          }
        });
    void hydrate
      .catch(() => {
        /* keep mount state */
      })
      .finally(() => {
        if (!cancelled) setDraftReady(true);
      });
    return () => {
      cancelled = true;
    };
    // Restore once per lead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadNotesKey]);

  useEffect(() => {
    if (!draftReady) return;
    const timer = window.setTimeout(() => {
      void saveQuoteDraft({
        leadKey: quoteDraftKey(leadNotesKey, data.quoteVersion),
        step,
        data,
        leadName: quoteLead?.name,
        referenceNumber: quoteLead?.referenceNumber,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [draftReady, leadNotesKey, step, data, quoteLead?.name, quoteLead?.referenceNumber]);

  useEffect(() => {
    if (!quoteDetailsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuoteDetailsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quoteDetailsOpen]);

  // Keep proposal itinerary text in sync with schedule while auto mode is on
  useEffect(() => {
    if (!data.proposalTimingsAuto) return;
    const next = buildItineraryProposalText({
      embarkation: data.embarkation,
      departure: data.departure,
      returnTime: data.returnTime,
      disembarkation: data.disembarkation,
    });
    setData((prev) =>
      prev.proposalTimingsAuto && prev.proposalTimingsNotes !== next
        ? { ...prev, proposalTimingsNotes: next }
        : prev,
    );
  }, [
    data.embarkation,
    data.departure,
    data.returnTime,
    data.disembarkation,
    data.proposalTimingsAuto,
  ]);

  const fieldCls = (key: keyof FormData | string) => {
    const k = String(key);
    if (confirmedKeys.has(k)) return `${inputCls} ${PREFILL_CONFIRMED_CLS}`;
    return prefilledKeys.has(k) ? `${inputCls} ${PREFILL_INPUT_CLS}` : inputCls;
  };

  const confirmKey = (key: string) =>
    setConfirmedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  const pendingPrefillConfirms = useMemo(
    () =>
      collectPrefillConfirmKeys({
        prefilledKeys,
        confirmedKeys,
        requiresInserts: data.requiresInserts,
        selectedInserts: data.selectedInserts,
        lowConfidenceKeys,
        ambiguousFields,
      }),
    [prefilledKeys, confirmedKeys, data.requiresInserts, data.selectedInserts, lowConfidenceKeys, ambiguousFields],
  );

  const confirmAllPrefilledSuggestions = useCallback(() => {
    setConfirmedKeys((prev) => {
      const next = new Set(prev);
      for (const key of pendingPrefillConfirms) next.add(key);
      return next;
    });
  }, [pendingPrefillConfirms]);

  const expandDropdown = (key: string) =>
    setExpandedDropdowns((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  const dropdownProps = (key: string) => ({
    prefilled: prefilledKeys.has(key),
    confirmed: confirmedKeys.has(key),
    onConfirm: () => confirmKey(key),
    collapsedOptions: prefilledKeys.has(key) && !expandedDropdowns.has(key),
    onExpandOptions: () => expandDropdown(key),
  });

  const clearPrefill = (key: string) => {
    setPrefilledKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setConfirmedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const set = (key: keyof FormData, val: unknown) => {
    clearPrefill(String(key));
    setData((prev) => {
      const next = { ...prev, [key]: val } as FormData;
      if (
        next.proposalTimingsAuto &&
        (key === 'embarkation' ||
          key === 'departure' ||
          key === 'returnTime' ||
          key === 'disembarkation')
      ) {
        if (key === 'departure') {
          next.embarkation = embarkationFromDeparture(String(val || next.departure));
        }
        if (key === 'disembarkation') {
          next.returnTime = returnFromDisembarkation(String(val || next.disembarkation));
        }
        next.proposalTimingsNotes = buildItineraryProposalText(next);
      }
      if (key === 'eventType') {
        const wedding = /wedding|engagement/i.test(String(val || ''));
        next.proposalCategory = wedding ? 'wedding' : next.proposalCategory;
      }
      // Re-require Cost Approval when money-affecting fields change after approve
      if (
        prev.costApproved &&
        [
          'guestCount',
          'vesselType',
          'embarkation',
          'departure',
          'returnTime',
          'disembarkation',
          'menuType',
          'selectedLineIds',
          'bespokeLines',
          'marginPercent',
          'discountPercent',
          'repeatDiscountPercent',
          'commissionPercent',
          'repeatClient',
          'applyRepeatDiscount',
          'applyClientDiscount',
          'weeklyPeriod',
          'dayPeriod',
          'groupBracket',
          'noOfTables',
          'totalCost',
          'baseCostAuto',
          'eventDate',
          'dateFlexible',
          'eventType',
          'agentReferral',
          'lineAmountOverrides',
        ].includes(key)
      ) {
        next.costApproved = false;
      }
      return next;
    });
  };

  const toggleLine = (id: string) => {
    setPrefilledLineIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setData((prev) => {
      const selectedLineIds = prev.selectedLineIds.includes(id)
        ? prev.selectedLineIds.filter((x) => x !== id)
        : [...prev.selectedLineIds, id];
      return { ...prev, selectedLineIds, costApproved: false };
    });
  };

  const hasSheetPrefill = prefilledKeys.size > 0 || prefilledLineIds.size > 0;

  const marginOverride =
    data.marginPercent.trim() !== '' && Number.isFinite(Number(data.marginPercent))
      ? Number(data.marginPercent) / 100
      : null;

  const financeInput = useMemo(
    () => ({
      ...data,
      marginOverride,
      // Auto mode: always roll up from cost lines + bespoke (ignore stale manual WEOTT).
      totalCost: baseCostAuto ? '' : data.totalCost,
    }),
    [data, marginOverride, baseCostAuto, catalogEpoch],
  );
  const fin = calcFinancials(financeInput);
  const baseCostBreakdown = calcBaseCostBreakdown(financeInput);

  const sheetTargets = useMemo(() => {
    if (!quoteLead) return null;
    const rateDate = rateEventDateFromLead(quoteLead, data.eventDate, Boolean(data.dateFlexible));
    const gold = goldTargetsFromRef(quoteLead.referenceNumber);
    return resolveSheetFinancialTargets(
      quoteLead,
      {
        quoteVersion: data.quoteVersion,
        vesselUi: data.vesselType[0],
        eventDate: rateDate,
        dateFlexible: data.dateFlexible,
        embarkation: data.embarkation,
        guests: parseFloat(data.guestCount) || 0,
      },
      gold
        ? {
            weottCost: gold.goldQuoteWeottCost,
            marginPercent: gold.marginPercent,
            packageCost: clientTotalsFromWeott(gold.goldQuoteWeottCost, gold.marginPercent).packageCost,
            weeklyPeriod: String(gold.form.weeklyPeriod || ''),
            dayPeriod: String(gold.form.dayPeriod || ''),
            groupBracket: String(gold.form.groupBracket || ''),
            source: 'gold_scenario',
          }
        : null,
    );
  }, [
    quoteLead,
    data.eventDate,
    data.dateFlexible,
    data.quoteVersion,
    data.vesselType,
    data.embarkation,
    data.guestCount,
  ]);

  const parity = useMemo(() => financialParityReport(fin, sheetTargets), [fin, sheetTargets]);

  const availableTemplates = useMemo(
    () => templatesForCategory(data.proposalCategory),
    [data.proposalCategory],
  );

  const availableInserts = useMemo(
    () =>
      filterInserts({
        category: data.proposalCategory,
        vesselHint: data.vesselType[0],
      }),
    [data.proposalCategory, data.vesselType],
  );

  const templateResolution = useMemo(
    () => resolveProposalTemplateFromForm(data, quoteLead),
    [
      data.proposalCategory,
      data.eventType,
      data.guestCount,
      data.embarkation,
      data.disembarkation,
      data.dayPeriod,
      data.eventDate,
      data.quoteVersion,
      data.progressNotes,
      quoteLead,
    ],
  );

  const syncAutoTemplate = useCallback(() => {
    if (templateManualRef.current) return;
    const { templateId } = templateResolution;
    if (!templateId) return;
    setData((prev) => {
      if (prev.templateId === templateId) return prev;
      setConfirmedKeys((c) => {
        const next = new Set(c);
        next.delete('templateId');
        return next;
      });
      return { ...prev, templateId };
    });
    setPrefilledKeys((prev) => {
      if (prev.has('templateId')) return prev;
      const next = new Set(prev);
      next.add('templateId');
      return next;
    });
  }, [templateResolution]);

  useEffect(() => {
    if (step === 7) syncAutoTemplate();
  }, [step, syncAutoTemplate, templateResolution.templateId]);

  useEffect(() => {
    if (prefilledKeys.has('templateId') && !templateManualRef.current) {
      syncAutoTemplate();
    }
  }, [
    data.eventType,
    data.proposalCategory,
    data.guestCount,
    data.embarkation,
    data.disembarkation,
    data.dayPeriod,
    data.quoteVersion,
    syncAutoTemplate,
    prefilledKeys,
  ]);
  const templateCatalog = useMemo(
    () => indexProposalTemplates(data.proposalCategory),
    [data.proposalCategory],
  );
  const insertCatalog = useMemo(
    () => indexProposalInserts({ category: data.proposalCategory }),
    [data.proposalCategory],
  );

  const suggestedTemplate = availableTemplates.find((t) => t.id === data.templateId);
  const templatesVisible =
    showAllTemplates || !prefilledKeys.has('templateId')
      ? availableTemplates
      : suggestedTemplate
        ? [suggestedTemplate]
        : availableTemplates;

  const [insertPanelOpen, setInsertPanelOpen] = useState(false);
  const [insertKindFilter, setInsertKindFilter] = useState<'all' | 'vessel' | 'staff'>('all');

  useEffect(() => {
    setRatesNote(getCatalogRatesNote());
    const unsub = subscribeCatalog((note) => {
      setRatesNote(note);
      setCatalogEpoch((n) => n + 1);
    });
    void pullWorkbookToUx();
    return unsub;
  }, []);

  // Keep Base Cost synced to the formula while it's in "auto" mode.
  useEffect(() => {
    if (!baseCostAuto) return;
    setData((prev) => ({ ...prev, totalCost: calcBaseCostBreakdown(prev).total.toFixed(2) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    baseCostAuto,
    data.vesselType,
    data.eventType,
    data.menuType,
    data.guestCount,
    data.eventDate,
    data.dateFlexible,
    data.embarkation,
    data.departure,
    data.returnTime,
    data.disembarkation,
    data.selectedUpgrades,
    data.selectedLineIds,
    data.bespokeLines,
    data.lineAmountOverrides,
    data.weeklyPeriod,
    data.dayPeriod,
    data.groupBracket,
    data.noOfTables,
  ]);

  const handlePreview = (field: string, option: string | null) => {
    setPreviewField(option ? field : null);
    setPreviewOption(option);
  };
  const previewImg = getStoredPreview(previewField, previewOption);

  const toggleInsert = (id: string) => {
    setConfirmedKeys((prev) => {
      const next = new Set(prev);
      next.delete(`insert:${id}`);
      return next;
    });
    set(
      'selectedInserts',
      data.selectedInserts.includes(id)
        ? data.selectedInserts.filter((x) => x !== id)
        : [...data.selectedInserts, id],
    );
  };

  const confirmInsert = (id: string) => confirmKey(`insert:${id}`);

  const handleGenerate = () =>
    runProposalGeneration({
      data,
      financeInput,
      fin,
      quoteLead,
      leadNotesKey,
      parity,
      sheetTargets,
      templateResolution,
      prefilledKeys,
      confirmedKeys,
      fromSavedGenerateRef,
      pendingGenerateIdRef,
      setErrorMessage,
      setStage,
      setStep,
      navigate,
    });


  const persistWizardQuote = async (next: FormData) => {
    const version = acceptQuoteVersion(next.quoteVersion) || 'V1';
    const quoteId = savedQuoteId(leadNotesKey, version);
    if (!quoteId) {
      throw new Error('This quote has no lead reference yet');
    }
    const existing = getSavedQuote(quoteId);
    const stem = proposalFileStem({
      contactName: quoteLead?.name,
      companyName: quoteLead?.company,
      referenceCode: quoteLead?.referenceNumber,
      quoteVersion: version,
    });
    const approved = Boolean(next.costApproved);
    const priced = next === data ? fin : calcFinancials({
      ...next,
      marginOverride:
        next.marginPercent.trim() !== '' && Number.isFinite(Number(next.marginPercent))
          ? Number(next.marginPercent) / 100
          : null,
      totalCost: baseCostAuto ? '' : next.totalCost,
    });
    reportFinanceQuietly(next, priced, quoteLead?.referenceNumber);
    try {
      return await persistSavedQuote({
      id: quoteId,
      leadKey: leadNotesKey,
      leadName: quoteLead?.name,
      referenceNumber: quoteLead?.referenceNumber,
      title: `${stem} (${version})`,
      vesselType: next.vesselType.join(', '),
      eventType: next.eventType,
      guestCount: next.guestCount,
      eventDate: next.eventDate,
      grandTotal: priced.grand,
      costSnapshot: freezeCostSnapshot(priced),
      step,
      data: next,
      lead: quoteLead,
      proposalId: existing?.proposalId,
      updatedAt: existing?.updatedAt,
      reviewStatus: approved ? 'approved' : existing?.reviewStatus === 'disapproved' ? 'disapproved' : 'pending',
      reviewedAt: new Date().toISOString(),
    });
    } catch (err) {
      if (isQuoteStaleConflict(err)) {
        const remote = (await getSavedQuoteAsync(quoteId)) || getSavedQuote(quoteId);
        if (remote?.data && Object.keys(remote.data).length) {
          setData(() =>
            fillRatePeriods({
              ...INIT,
              ...(coerceApplyClientDiscount(remote.data as Record<string, unknown>) as FormData),
              quoteVersion: version,
            }),
          );
        }
        const notice = serverNewerNotice(remote);
        toastError({
          key: 'quote-stale',
          title: notice.title,
          description: notice.description,
          err,
        });
        return undefined;
      }
      if ((err as { localSaved?: boolean }).localSaved) {
        const msg = String((err as Error)?.message || '');
        const authFail = /401|authentication|sign in|session expired/i.test(msg);
        toastError({
          key: 'quote-cloud',
          title: 'Quote saved on this device',
          description: authFail
            ? 'Team session expired. Sign in again so this quote can sync and PDFs can generate.'
            : msg || 'Could not reach the shared workspace. Sync will retry automatically.',
          err,
        });
        return getSavedQuote(quoteId) || existing || undefined;
      }
      throw err;
    }
  };

  const amendQuoteFromStep6 = () => {
    set('costApproved', false);
    void persistWizardQuote({ ...data, costApproved: false });
    setErrorMessage('');
    setStep6ShareOpen(false);
    goTo(4);
  };

  const approveAndContinueFromStep6 = () => {
    const blocked = approvalAdvanceMessage({
      costApproved: data.costApproved,
      blocked: costApprovalBlocked(parity, sheetTargets),
      hint: parity.hints[0],
    });
    if (blocked) {
      setErrorMessage(blocked);
      return;
    }
    if (!data.costApproved) {
      set('costApproved', true);
      void persistWizardQuote({ ...data, costApproved: true }).then((saved) => {
        if (!saved) return;
        setQuoteDetailsOpen(false);
        setErrorMessage('');
        goForward();
      });
      return;
    }
    setErrorMessage('');
    goForward();
  };

  const openStep6ShareForApproval = async () => {
    if (step6Sharing) return;
    setStep6Sharing(true);
    try {
      const saved = await persistWizardQuote(data);
      if (!saved) return;
      const quote = saved || getSavedQuote(savedQuoteId(leadNotesKey, data.quoteVersion || 'V1'));
      if (!quote) {
        toastError({
          key: 'share-quote',
          title: 'Could not prepare a review link',
          description: 'Save the quote, then try Share for Approval again.',
        });
        return;
      }
      setStep6ShareQuote(quote);
      setStep6ShareOpen(true);
    } catch (err) {
      toastError({
        key: 'share-quote',
        title: 'Could not prepare a review link',
        description: formatError(err, 'Could not write the quote for sharing. Try again.'),
      });
    } finally {
      setStep6Sharing(false);
    }
  };

  const shareStep6Quote = async (channel: ShareChannel, quote: SavedQuote) => {
    try {
      const result = await openQuoteShareWeb(channel, quote);
      if (channel === 'link' || result === 'copied') {
        setStep6ShareCopied(true);
        window.setTimeout(() => setStep6ShareCopied(false), 1600);
        toastSuccess({
          key: 'share-quote',
          title: 'Quote page link copied',
          description: 'Send it to a peer or manager without leaving Cost Approval.',
        });
      } else if (result === 'opened-copied') {
        toastSuccess({
          key: 'share-quote',
          title: channel === 'dropbox' ? 'Opened Dropbox on the web' : 'Opened Google Drive on the web',
        });
      } else if (channel === 'email') {
        toastSuccess({
          key: 'share-quote',
          title: 'Opened Gmail — To is blank',
        });
      } else {
        toastSuccess({
          key: 'share-quote',
          title: 'Opened WhatsApp Web',
        });
      }
    } catch {
      toastError({
        key: 'share-quote',
        title: 'Could not share this quote',
        description: 'Try again, or copy the quote page URL from Saved Quotes.',
      });
    }
  };

  const handleSaveQuote = async () => {
    try {
      const saved = await persistWizardQuote(data);
      if (!saved) return;
      await saveQuoteDraft({
        leadKey: quoteDraftKey(leadNotesKey, data.quoteVersion),
        step,
        data,
        leadName: quoteLead?.name,
        referenceNumber: quoteLead?.referenceNumber,
      });
      if (quoteLead) setQuoteLead(quoteLead);
      toastSuccess({
        key: 'save-quote',
        title: 'Quote saved',
        description: 'Opening Saved Quotes.',
      });
      navigate('/saved-quotes');
    } catch (err) {
      toastError({
        key: 'save-quote',
        title: 'Could not save quote',
        description: formatError(err, 'Could not write the quote to the database. Try again.'),
      });
    }
  };

  useEffect(() => {
    if (!draftReady) return;
    const pendingId = peekPendingGenerate();
    if (!pendingId) return;
    const row = getSavedQuote(pendingId);
    const formBlank = !data.vesselType?.length && !data.eventType && !String(data.guestCount || '').trim();
    const quoteHasDetail = Boolean(row && (row.vesselType || row.eventType || row.guestCount));
    if (formBlank && quoteHasDetail) return;
    consumePendingGenerate();
    const t = window.setTimeout(() => {
      void handleGenerate();
    }, 80);
    return () => window.clearTimeout(t);
    // Start only after the saved quote's vessel, event, and guests are on the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftReady, data.vesselType, data.eventType, data.guestCount]);

  const eventCoreSheetPage = Boolean(
    data.budget ||
      (quoteLead &&
        (quoteLead.preparedBy || quoteLead.market || quoteLead.yearOfEvent || quoteLead.bestTimeToCall)),
  );
  const eventCorePageCount = eventCoreSheetPage ? 4 : 3;
  const costSectionCount = SECTION_META.filter((section) => section.id !== 'contingency').length;
  const stepTitle = STEPS.find((item) => item.n === step)?.label ?? '';

  const advance = () => {
    setErrorMessage('');
    if (step === 1 && eventCorePage < eventCorePageCount - 1) {
      setEventCorePage((page) => page + 1);
      return;
    }
    if (step === 4 && costSectionIndex < costSectionCount - 1) {
      setCostSectionIndex((index) => index + 1);
      return;
    }
    if (step === 3) setCostSectionIndex(0);
    goForward();
  };

  const retreat = () => {
    if (step === 1 && eventCorePage > 0) {
      setEventCorePage((page) => page - 1);
      return;
    }
    if (step === 4 && costSectionIndex > 0) {
      setCostSectionIndex((index) => index - 1);
      return;
    }
    if (step === 2) setEventCorePage(eventCorePageCount - 1);
    if (step === 5) setCostSectionIndex(costSectionCount - 1);
    goBack();
  };

  const pageVariants = {
    initial: { opacity: 0, x: 24 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -24 },
  };

  const leadCompany = quoteLead?.company && quoteLead.company !== '—' ? quoteLead.company : '';
  const leadWhen = [quoteLead?.eventDateDisplay, quoteLead?.fullEventDate].find(
    (value) => value && value !== '—',
  );

  return (
    <div className="flex bg-white" style={{ minHeight: 'calc(100vh - 4rem)' }}>
      {quoteLead ? (
        <aside className="sticky top-16 flex h-[calc(100vh-4rem)] w-[280px] shrink-0 items-center justify-center bg-[#FFF1F0] px-5">
          <div className="flex w-full items-center gap-3 rounded-[16px] border border-[#FF5A45]/15 bg-white px-3.5 py-3.5 shadow-sm">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white"
              style={{ backgroundColor: quoteLead.color || '#FF5A45' }}
            >
              {quoteLead.initials || <UserRound className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#FF5A45]">Quote for</p>
              <p className="truncate text-[15px] font-bold leading-tight text-[#101a15]" title={quoteLead.name}>
                {quoteLead.name}
              </p>
              {leadCompany ? (
                <p className="truncate text-[12.5px] text-[#8fa89a]" title={leadCompany}>
                  {leadCompany}
                </p>
              ) : null}
              {leadWhen ? <p className="truncate text-[12px] text-[#8fa89a]">{leadWhen}</p> : null}
            </div>
          </div>
        </aside>
      ) : null}

      {/* ── Center: form content ── */}
      <main ref={mainRef} data-page-scroll className="min-w-0 flex-1 overflow-y-auto bg-white">
        <div className={`mx-auto py-10 ${step === 4 ? 'max-w-[860px] px-8' : 'max-w-[640px] px-12'}`}>
          <h1 className="mb-8 text-[28px] font-bold tracking-tight text-[#101a15]">{stepTitle}</h1>
          <AnimatePresence mode="wait" initial={false}>

            {/* STEP 1 — Event Core, page 1: source and vessel */}
            {step === 1 && eventCorePage === 0 && (
              <motion.div key="step1-details" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                <p className={sectionLabelCls}>Your Event Details</p>
                {hasSheetPrefill ? (
                  <p className="mb-4 rounded-[10px] border border-blue-200 bg-blue-50/80 px-4 py-2.5 text-[12px] text-blue-900">
                    <span className="font-semibold">Blue fields</span> were auto-filled from Enquiry / Sheets — click to confirm (green glow), or edit any time.
                  </p>
                ) : null}

                <div className="mb-7">
                  <FormSelect
                    label="Source"
                    field="source"
                    options={SOURCE_TYPES}
                    value={data.source}
                    onChange={(v) => set('source', v)}
                    helper="Where this enquiry originated from"
                    {...dropdownProps('source')}
                  />
                  <p className="mt-1.5 text-[11.5px] text-gray-400">This should match how the lead first reached us.</p>
                </div>

                <div className="mb-7">
                  <label className={fieldLabelCls}>Best time to call (if they have specified)</label>
                  <input
                    type="text"
                    value={data.bestTimeToCall || ''}
                    onChange={(e) => set('bestTimeToCall', e.target.value)}
                    placeholder="Time and/or days they've mentioned"
                    className={fieldCls('bestTimeToCall')}
                  />
                </div>

                <p className={sectionLabelCls}>Vessel &amp; Event Type</p>
                <div className="mb-7 grid grid-cols-2 gap-5">
                  <FormMultiSelect
                    label="Vessel Type"
                    field="vesselType"
                    options={VESSEL_TYPES}
                    value={data.vesselType}
                    {...dropdownProps('vesselType')}
                    onChange={(v) => {
                      clearPrefill('vesselType');
                      const tables = tablesForVessel(v[0] || '');
                      setData((prev) => {
                        const parts = buildRateParts({
                          vesselUi: v[0] || '',
                          eventDate: prev.eventDate,
                          dateFlexible: prev.dateFlexible,
                          embarkation: prev.embarkation,
                          departure: prev.departure,
                          guests: parseFloat(prev.guestCount) || 0,
                        });
                        return {
                          ...prev,
                          vesselType: v,
                          noOfTables: tables,
                          weeklyPeriod: parts.weeklyPeriod,
                          dayPeriod: parts.dayPeriod,
                          groupBracket: parts.groupBracket,
                          costApproved: false,
                        };
                      });
                    }}
                    onPreview={handlePreview}
                  />
                  <FormSelect
                    label="Event Type"
                    field="eventType"
                    options={EVENT_TYPES}
                    value={data.eventType}
                    onChange={(v) => set('eventType', v)}
                    onPreview={handlePreview}
                    {...dropdownProps('eventType')}
                  />
                </div>
              </motion.div>
            )}

            {/* STEP 1 — Event Core, page 2: quote inputs */}
            {step === 1 && eventCorePage === 1 && (
              <motion.div key="step1-inputs" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                <p className={sectionLabelCls}>Quote Builder inputs</p>
                <div className="mb-7 grid grid-cols-2 gap-5">
                  <div>
                    <label className={fieldLabelCls}>Quote version</label>
                    <div className="flex items-stretch gap-2">
                      <button
                        type="button"
                        aria-label="Previous quote version"
                        onClick={() => stepQuoteVersion(-1)}
                        className="flex w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#e3e6e4] text-[18px] font-semibold text-gray-700 hover:border-[#FF5A45]"
                      >
                        −
                      </button>
                      <select
                        value={
                          (QUOTE_VERSIONS as readonly string[]).includes(data.quoteVersion)
                            ? data.quoteVersion
                            : laterQuoteVersion(data.quoteVersion) || 'V1'
                        }
                        onChange={(e) => applyQuoteVersion(e.target.value)}
                        aria-label="Quote version"
                        className={`${fieldCls('quoteVersion')} min-w-0 flex-1`}
                      >
                        {QUOTE_VERSIONS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                        {laterQuoteVersion(data.quoteVersion) ? (
                          <option value={data.quoteVersion}>{data.quoteVersion}</option>
                        ) : null}
                      </select>
                      <button
                        type="button"
                        aria-label="Next quote version"
                        onClick={() => stepQuoteVersion(1)}
                        className="flex w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#e3e6e4] text-[18px] font-semibold text-gray-700 hover:border-[#FF5A45]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Weekly period</label>
                    <select
                      value={data.weeklyPeriod}
                      onChange={(e) => set('weeklyPeriod', e.target.value)}
                      className={fieldCls('weeklyPeriod')}
                    >
                      <option value="">Auto from date</option>
                      {WEEKLY_PERIODS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Day period</label>
                    <select
                      value={data.dayPeriod}
                      onChange={(e) => set('dayPeriod', e.target.value)}
                      className={fieldCls('dayPeriod')}
                    >
                      <option value="">Auto from departure</option>
                      {DAY_PERIODS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Group bracket</label>
                    <select
                      value={data.groupBracket}
                      onChange={(e) => set('groupBracket', e.target.value)}
                      className={fieldCls('groupBracket')}
                    >
                      <option value="">Auto from guests / vessel</option>
                      {GROUP_BRACKETS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mb-7">
                  <label className={fieldLabelCls}>Key items</label>
                  <input
                    type="text"
                    value={data.keyItems}
                    onChange={(e) => set('keyItems', e.target.value)}
                    placeholder="e.g. Canapés, drink tokens, DJ — short headline for the pack"
                    className={`${fieldCls('keyItems')} text-gray-800`}
                  />
                </div>
              </motion.div>
            )}

            {/* STEP 1 — Event Core, page 3: date */}
            {step === 1 && eventCorePage === 2 && (
              <motion.div key="step1-date" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                <p className={sectionLabelCls}>Event Date</p>
                <div className="mb-4">
                  <label className={fieldLabelCls}>
                    Date of Event
                    <span title="The calendar day this quote is built around">
                      <HelpCircle className="h-3.5 w-3.5 text-[#7c8a82]" />
                    </span>
                  </label>
                  <input
                    type="date"
                    value={data.eventDate}
                    onChange={(e) => set('eventDate', e.target.value)}
                    className={fieldCls('eventDate')}
                  />
                  {data.dateFlexible ? (
                    <p className="mt-1.5 text-[12px] font-semibold text-emerald-700">
                      {data.eventDate
                        ? 'Proposal will show this date with (Date TBC) underneath. Clear the date if the day is not fixed.'
                        : 'No calendar day. Weekly and day rates stay blank, and the cover says Date TBC.'}
                    </p>
                  ) : null}
                  {data.dateFlexible ? (
                    <div className="mt-3">
                      <label className={fieldLabelCls}>Date window</label>
                      <input
                        type="text"
                        value={data.dateWindow}
                        onChange={(e) => set('dateWindow', e.target.value)}
                        placeholder="e.g. Mon/Tue Dec 2026"
                        className={fieldCls('dateWindow')}
                      />
                      <p className="mt-1.5 text-[12px] text-gray-400">
                        Shown for the team only. This note does not set a weekday or a rate band.
                      </p>
                    </div>
                  ) : null}
                </div>
                <div className="mb-7 rounded-[10px] border border-[#e3e6e4] p-4">
                  <p className="text-[13px] font-semibold text-gray-800">Date Flexibility</p>
                  <p className="mt-0.5 text-[12px] text-gray-400">
                    Pulled from the Lead Sheet. TBC selects Flexible; otherwise Fixed. Flexible still prints the date, with (Date TBC) on the line below.
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="Date Flexibility"
                    className="mt-3 grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={!data.dateFlexible}
                      onClick={() => {
                        clearPrefill('dateFlexible');
                        set('dateFlexible', false);
                      }}
                      className={`rounded-[8px] border px-3 py-2.5 text-[13px] font-semibold transition-colors ${
                        !data.dateFlexible
                          ? `${PREFILL_CONFIRMED_SURFACE} ${PREFILL_CONFIRMED_CLS}`
                          : 'border-[#e3e6e4] bg-white text-gray-700 hover:border-[#cfd6d2]'
                      }`}
                    >
                      Fixed
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={data.dateFlexible}
                      onClick={() => {
                        clearPrefill('dateFlexible');
                        set('dateFlexible', true);
                      }}
                      className={`rounded-[8px] border px-3 py-2.5 text-[13px] font-semibold transition-colors ${
                        data.dateFlexible
                          ? `${PREFILL_CONFIRMED_SURFACE} ${PREFILL_CONFIRMED_CLS}`
                          : 'border-[#e3e6e4] bg-white text-gray-700 hover:border-[#cfd6d2]'
                      }`}
                    >
                      Flexible
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 1 — Event Core, page 4: enquiry sheet details, only when the lead has them */}
            {step === 1 && eventCorePage === 3 && eventCoreSheetPage && (
              <motion.div key="step1-sheet" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                {data.budget ? (
                  <div className="mb-7">
                    <p className={sectionLabelCls}>Budget (from Enquiry)</p>
                    <p className={`rounded-[10px] border border-[#e3e6e4] px-4 py-3 text-[13px] font-semibold text-gray-800 ${prefilledKeys.has('budget') ? PREFILL_INPUT_CLS : 'bg-[#FFF1F0]'}`}>
                      {data.budget}
                    </p>
                  </div>
                ) : null}

                {quoteLead && (quoteLead.preparedBy || quoteLead.market || quoteLead.yearOfEvent || quoteLead.bestTimeToCall) ? (
                  <div className="mb-7 overflow-hidden rounded-[10px] border border-[#e3e6e4]">
                    <p className="border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#7c8a82]">
                      Sheets SoT (Sapphire aliases)
                    </p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-[12px] text-gray-700">
                      {quoteLead.preparedBy && (
                        <>
                          <dt className="text-gray-400">Prepared by (REP)</dt>
                          <dd className="font-semibold">{quoteLead.preparedBy}</dd>
                        </>
                      )}
                      {quoteLead.market && (
                        <>
                          <dt className="text-gray-400">Market</dt>
                          <dd className="font-semibold">{quoteLead.market}</dd>
                        </>
                      )}
                      {quoteLead.yearOfEvent && (
                        <>
                          <dt className="text-gray-400">Year of event</dt>
                          <dd className="font-semibold">{quoteLead.yearOfEvent}</dd>
                        </>
                      )}
                      {quoteLead.bestTimeToCall && (
                        <>
                          <dt className="text-gray-400">Best time to call</dt>
                          <dd className="font-semibold">{quoteLead.bestTimeToCall}</dd>
                        </>
                      )}
                      {quoteLead.groupSize && (
                        <>
                          <dt className="text-gray-400">Group size (sheet)</dt>
                          <dd className="font-semibold">
                            {quoteLead.groupSize}
                            {quoteLead.groupSizeQuote != null ? ` → quote ${quoteLead.groupSizeQuote}` : ''}
                          </dd>
                        </>
                      )}
                    </dl>
                  </div>
                ) : null}
              </motion.div>
            )}

            {/* STEP 2 — Guest Count */}
            {step === 2 && (
              <motion.div key="step2" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                <p className={sectionLabelCls}>Guest Count</p>
                <div className="mb-5 grid grid-cols-2 gap-5">
                  <div>
                    <label className={fieldLabelCls}>Guests (quote / lower)</label>
                    <input
                      type="number"
                      min={0}
                      value={data.guestCount}
                      onChange={(e) => {
                        set('guestCount', e.target.value);
                        confirmKey('guestCount');
                      }}
                      placeholder="e.g. 80"
                      className={fieldCls('guestCount')}
                    />
                    {ambiguousFields.has('guestCount') && !data.guestCount ? (
                      <p className="mt-1.5 text-[11.5px] text-amber-700">
                        Group size on the sheet is ambiguous — enter the quote count before generating.
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Guests high (proposal range)</label>
                    <input
                      type="number"
                      min={0}
                      value={data.guestCountHigh}
                      onChange={(e) => set('guestCountHigh', e.target.value)}
                      placeholder="Optional upper bound"
                      className={fieldCls('guestCountHigh')}
                    />
                  </div>
                </div>
                <div className="mb-7">
                  <label className={fieldLabelCls}>No. of tables</label>
                  <input
                    type="number"
                    min={0}
                    value={data.noOfTables}
                    onChange={(e) => set('noOfTables', e.target.value)}
                    placeholder="For Section 9 decor × tables"
                    className={fieldCls('noOfTables')}
                  />
                  <p className="mt-1.5 text-[11.5px] text-gray-400">
                    Fixed by vessel: Avontuur 15, London Rose 15, Golden Salamander 8. Other boats are entered manually.
                  </p>
                </div>
              </motion.div>
            )}

            {/* STEP 3 — Schedule Timings */}
            {step === 3 && (
              <motion.div key="step3-schedule" variants={pageVariants} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.25 }}>
                <p className={sectionLabelCls}>Schedule Timings</p>
                <div className="grid grid-cols-2 gap-5">
                  {(
                    [
                      ['Embarkation', 'embarkation'],
                      ['Departure', 'departure'],
                      ['Return', 'returnTime'],
                      ['Disembarkation', 'disembarkation'],
                    ] as [string, keyof FormData][]
                  ).map(([label, key]) => (
                    <div key={key}>
                      <label className={fieldLabelCls}>{label}</label>
                      <input
                        type="time"
                        value={data[key] as string}
                        onChange={(e) => set(key, e.target.value)}
                        className={fieldCls(key)}
                      />
                    </div>
                  ))}
                </div>

                <ItineraryWatch
                  embarkation={data.embarkation}
                  departure={data.departure}
                  returnTime={data.returnTime}
                  disembarkation={data.disembarkation}
                  onChangeField={(key, value) => set(key, value)}
                />
              </motion.div>
            )}

            {/* STEP 4 — Cost Lines (Quote Builder Sections 1–13) — catering is Section 2 */}
            {step === 4 && (
              <motion.div
                key="step4-cost-lines"
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <QuoteCostLines
                  data={financeInput}
                  selectedLineIds={data.selectedLineIds}
                  bespokeLines={data.bespokeLines}
                  prefilledLineIds={prefilledLineIds}
                  prefilledBespoke={prefilledKeys.has('bespokeLines')}
                  activeIndex={costSectionIndex}
                  onActiveIndex={setCostSectionIndex}
                  onToggleLine={toggleLine}
                  onBespokeChange={(lines) => {
                    clearPrefill('bespokeLines');
                    set('bespokeLines', lines);
                  }}
                />
              </motion.div>
            )}

            {/* STEP 5 — Financials (margin + grand total after all cost lines) */}
            {step === 5 && (
              <motion.div
                key="step5-financials"
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <p className={sectionLabelCls}>Client Status</p>
                <p className="mb-3 text-[12px] text-gray-500">
                  Repeat client sets the starting margin. Its discount is a separate percent and reduces the client’s pre-VAT price.
                </p>
                <div className={`mb-7 flex items-center justify-between rounded-[10px] border border-[#e3e6e4] p-4 ${prefilledKeys.has('repeatClient') ? PREFILL_INPUT_CLS : ''}`}>
                  <div>
                    <p className="text-[13px] font-semibold text-gray-800">Repeat Client</p>
                    <p className="text-[12px] text-gray-400">Starting target margin is 15% instead of 25%. Enter the repeat discount below when one applies.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => set('repeatClient', !data.repeatClient)}
                    className={`relative h-7 w-14 rounded-full transition-colors ${data.repeatClient ? 'bg-[#FF5A45]' : 'bg-gray-200'} ${prefilledKeys.has('repeatClient') ? PREFILL_TOGGLE_CLS : ''}`}
                  >
                    <motion.div
                      animate={{ x: data.repeatClient ? 28 : 2 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                      className="absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm"
                    />
                  </button>
                </div>
                <div className={`mb-7 flex items-center justify-between rounded-[10px] border border-[#e3e6e4] p-4 ${prefilledKeys.has('applyClientDiscount') ? PREFILL_INPUT_CLS : ''}`}>
                  <div>
                    <p className="text-[13px] font-semibold text-gray-800">Apply Client Discount</p>
                    <p className="text-[12px] text-gray-400">Discretionary. Takes this % of the pre-VAT total off profit. The client price stays as priced.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => set('applyClientDiscount', !data.applyClientDiscount)}
                    className={`relative h-7 w-14 rounded-full transition-colors ${data.applyClientDiscount ? 'bg-[#FF5A45]' : 'bg-gray-200'} ${prefilledKeys.has('applyClientDiscount') ? PREFILL_TOGGLE_CLS : ''}`}
                  >
                    <motion.div
                      animate={{ x: data.applyClientDiscount ? 28 : 2 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                      className="absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm"
                    />
                  </button>
                </div>

                <div className={`mb-7 flex items-center justify-between rounded-[10px] border border-[#e3e6e4] p-4 ${prefilledKeys.has('agentReferral') ? PREFILL_INPUT_CLS : ''}`}>
                  <div>
                    <p className="text-[13px] font-semibold text-gray-800">Agent Referral</p>
                    <p className="text-[12px] text-gray-400">Takes this % of the pre-VAT total, after any repeat discount, off profit. The client price stays as priced.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => set('agentReferral', !data.agentReferral)}
                    className={`relative h-7 w-14 rounded-full transition-colors ${data.agentReferral ? 'bg-[#FF5A45]' : 'bg-gray-200'} ${prefilledKeys.has('agentReferral') ? PREFILL_TOGGLE_CLS : ''}`}
                  >
                    <motion.div
                      animate={{ x: data.agentReferral ? 28 : 2 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                      className="absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm"
                    />
                  </button>
                </div>

                <p className={sectionLabelCls}>Totals &amp; margin</p>
                <p className="mb-3 text-[11.5px] text-gray-400">
                  After Sections 1–13: Cost Mother rates, then contingency {(CONTINGENCY_RATE * 100).toFixed(2)}%, then margin. A repeat-client discount reduces the client pre-VAT price. A client discount and agent commission come off profit and do not change that price. Commission uses the price after the repeat discount.
                  {ratesNote ? ` ${ratesNote}` : ''}
                </p>

                <div className="mb-5 grid grid-cols-2 gap-4">
                  <div>
                    <label className={fieldLabelCls}>Target Margin %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={data.marginPercent}
                      onChange={(e) => set('marginPercent', e.target.value)}
                      placeholder={data.repeatClient ? '15' : '25'}
                      className={fieldCls('marginPercent')}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Repeat Client Discount %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={data.repeatDiscountPercent}
                      onChange={(e) => {
                        set('repeatDiscountPercent', e.target.value);
                        set('applyRepeatDiscount', e.target.value.trim() !== '');
                      }}
                      placeholder={data.repeatClient ? 'Enter discount %' : '0'}
                      disabled={!data.repeatClient}
                      className={`${fieldCls('repeatDiscountPercent')} ${!data.repeatClient ? 'opacity-50' : ''}`}
                    />
                    {data.repeatClient && !String(data.repeatDiscountPercent || '').trim() ? (
                      <p className="mt-1 text-[11.5px] font-semibold text-[#E22A12]">Enter discount %</p>
                    ) : null}
                    {prefilledKeys.has('discountFromLeadNotes') && String(data.repeatDiscountPercent || '').trim() ? (
                      <p className="mt-1 text-[11.5px] font-semibold text-blue-800">
                        Auto-applied {data.repeatDiscountPercent}% from lead notes
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Client Discount % (If applicable)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={data.discountPercent}
                      onChange={(e) => set('discountPercent', e.target.value)}
                      placeholder={data.applyClientDiscount ? 'Enter discount %' : '0'}
                      disabled={!data.applyClientDiscount}
                      className={`${fieldCls('discountPercent')} ${!data.applyClientDiscount ? 'opacity-50' : ''}`}
                    />
                    {data.applyClientDiscount && !String(data.discountPercent || '').trim() ? (
                      <p className="mt-1 text-[11.5px] font-semibold text-[#E22A12]">Enter discount %</p>
                    ) : null}
                    {prefilledKeys.has('discountFromLeadNotes') && String(data.discountPercent || '').trim() ? (
                      <p className="mt-1 text-[11.5px] font-semibold text-blue-800">
                        Auto-applied {data.discountPercent}% from lead notes
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Agent Referral Commission % (If applicable)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={data.commissionPercent}
                      onChange={(e) => set('commissionPercent', e.target.value)}
                      placeholder={data.agentReferral ? '10' : '0'}
                      disabled={!data.agentReferral}
                      className={`${fieldCls('commissionPercent')} ${!data.agentReferral ? 'opacity-50' : ''}`}
                    />
                    {prefilledKeys.has('commissionFromLeadNotes') ? (
                      <p className="mt-1 text-[11.5px] font-semibold text-blue-800">
                        Auto-applied {data.commissionPercent || '0'}% from lead notes
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="mb-7 text-[11.5px] text-gray-400">
                  Blank margin uses Minimum target margin matrix (event × month), then repeat client 15% / new client 25%. A client discount does not change that baseline.
                </p>

                <div className="mb-4 overflow-hidden rounded-[10px] border border-[#e3e6e4]">
                  <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] text-gray-600">
                    <span className="flex items-center gap-2">
                      Vessel Hire ({baseCostBreakdown.hours}h)
                      {baseCostBreakdown.peak && (
                        <span className="rounded-full bg-[#FFF1F0] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#E22A12]">
                          Peak period
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-[#00e676]">£{baseCostBreakdown.vesselHire.toFixed(2)}</span>
                  </div>
                  {(
                    [
                      ['Catering', baseCostBreakdown.sectionTotals.catering || 0],
                      ['Catering equipment / surcharge', moneySum(baseCostBreakdown.sectionTotals.catering_equipment, baseCostBreakdown.sectionTotals.catering_surcharge)],
                      ['Beverages', baseCostBreakdown.sectionTotals.beverages || 0],
                      ['Entertainment', baseCostBreakdown.sectionTotals.entertainment || 0],
                      ['Decor (hours + tables)', moneySum(baseCostBreakdown.sectionTotals.decor, baseCostBreakdown.sectionTotals.decor_table)],
                      ['Staffing', baseCostBreakdown.sectionTotals.staff || 0],
                      ['In-house', baseCostBreakdown.sectionTotals.in_house || 0],
                      ['Other', baseCostBreakdown.sectionTotals.other || 0],
                      ['Financial admin', baseCostBreakdown.sectionTotals.financial || 0],
                      ['Bespoke', baseCostBreakdown.sectionTotals.bespoke || 0],
                      [`Contingency (${(CONTINGENCY_RATE * 100).toFixed(2)}%)`, baseCostBreakdown.contingency],
                    ] as [string, number][]
                  )
                    .filter(([, val]) => val > 0)
                    .map(([label, val]) => (
                      <div key={label} className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] text-gray-600">
                        <span>{label}</span>
                        <span className="font-semibold text-[#00e676]">£{val.toFixed(2)}</span>
                      </div>
                    ))}
                  <div className="flex items-center justify-between bg-[#f0fdf5] px-5 py-3 text-[13px] font-bold text-gray-700">
                    <span>Total Cost to WEOTT</span>
                    <span className="text-[14px] font-black text-slate-800">£{baseCostBreakdown.total.toFixed(2)}</span>
                  </div>
                </div>
                {baseCostBreakdown.notes.length > 0 && (
                  <ul className="mb-4 -mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-gray-400">
                    {baseCostBreakdown.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}

                <div className="mb-7">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className={fieldLabelCls}>Base Cost (£)</label>
                    {baseCostAuto ? (
                      <span className="rounded-full bg-[#f0fdf5] px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#00e676] [text-shadow:0_0_6px_rgba(0,230,118,0.55)]">
                        Auto-filled
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => set('baseCostAuto', true)}
                        className="text-[11px] font-semibold text-gray-400 underline-offset-2 hover:text-[#FF5A45] hover:underline"
                      >
                        Reset to auto
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={data.totalCost}
                    onChange={(e) => {
                      const value = e.target.value;
                      setData((prev) => {
                        const next = { ...prev, totalCost: value, baseCostAuto: false };
                        if (prev.costApproved) next.costApproved = false;
                        return next;
                      });
                    }}
                    placeholder="Enter base event cost"
                    className={`${inputCls} font-semibold text-[#00e676] [text-shadow:0_0_6px_rgba(0,230,118,0.55)]`}
                  />
                  <p className="mt-1.5 text-[11.5px] text-gray-400">
                    Rolled up from cost lines (Sections 1–14) — edit to override.
                  </p>
                </div>

                {(parseFloat(data.totalCost) > 0 || (fin.lines || []).length > 0) && (
                  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-[10px] border border-[#e3e6e4]">
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] bg-[#f0fdf5] px-5 py-3 text-[13px] font-bold text-gray-700">
                      <span>Total Cost to WEOTT</span>
                      <span className="font-black text-slate-800">£{fin.baseCost.toFixed(2)}</span>
                    </div>
                    {(
                      [
                        [`Margin (${(fin.margin * 100).toFixed(1)}%)`, fin.marginAmount],
                        ...(fin.discountAmount > 0
                          ? ([[`Repeat Client Discount (${(fin.discountPercent * 100).toFixed(1)}%)`, -fin.discountAmount]] as [string, number][])
                          : []),
                        ...(fin.clientDiscountAmount > 0
                          ? ([[`Client Discount (${(fin.clientDiscountPercent * 100).toFixed(1)}%)`, -fin.clientDiscountAmount]] as [string, number][])
                          : []),
                        ...(fin.commissionAmount > 0
                          ? ([[`Agent Commission (${(fin.commissionPercent * 100).toFixed(1)}%)`, fin.commissionAmount]] as [string, number][])
                          : []),
                        ['Updated Profit', fin.updatedProfit],
                      ] as [string, number][]
                    ).map(([label, val]) => (
                      <div key={label} className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] text-gray-600">
                        <span>{label}</span>
                        <span className="font-semibold text-slate-800">{formatFinMoney(label, val)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] bg-[#f0fdf5] px-5 py-3 text-[13px] font-bold text-gray-700">
                      <span>Cost to Client (exc VAT)</span>
                      <span className="font-black text-slate-800">{formatGbpPounds(fin.costToClient)}</span>
                    </div>
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] text-gray-600">
                      <span>VAT (20%)</span>
                      <span className="font-semibold text-slate-800">{formatGbpPounds(fin.vat)}</span>
                    </div>
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] text-gray-600">
                      <span>£ / guest (exc / inc VAT)</span>
                      <span className="font-semibold text-slate-800">
                        £{fin.costPerGuestExc.toFixed(2)} / £{fin.costPerGuestInc.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between bg-[#FF5A45] px-5 py-4 text-[14px] font-black text-white">
                      <span>Grand total (inc. VAT)</span>
                      <span className="text-white">{formatGbpPounds(fin.grand)}</span>
                    </div>
                  </motion.div>
                )}

                <div className="mt-7">
                  <p className={sectionLabelCls}>Package wording (optional)</p>
                  <textarea
                    value={data.packageWordingNotes}
                    onChange={(e) => set('packageWordingNotes', e.target.value)}
                    rows={3}
                    placeholder="One note per line — passed through to the proposal pack (REP wording)."
                    className={`${inputCls} min-h-[80px] resize-y`}
                  />
                </div>
              </motion.div>
            )}

            {/* STEP 6 — Cost Approval (after all quote inputs, before Proposal Pack) */}
            {step === 6 && (
              <motion.div
                key="step6-cost-approval"
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <p className={sectionLabelCls}>Cost Cross-Check</p>
                {displayQuoteKeyItems(data) ? (
                  <div className="mb-4 rounded-[10px] border border-[#FF5A45]/25 bg-[#FFF1F0] px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#E22A12]">Key items</p>
                    <p className="mt-1 text-[13px] font-semibold leading-snug text-gray-800" data-testid="cost-check-key-items">
                      {displayQuoteKeyItems(data)}
                    </p>
                  </div>
                ) : null}
                <p className="mb-4 text-[13px] leading-relaxed text-gray-500">
                  Compare computed totals to Quote Sheet / progress-notes targets before Proposal Pack.
                  {sheetTargets?.source ? (
                    <span className="mt-1 block text-[12px] text-blue-800">
                      Sheet target source: <span className="font-semibold">{sheetTargets.source.replace(/_/g, ' ')}</span>
                    </span>
                  ) : null}
                </p>

                {sheetTargets?.weottCost != null ? (
                  <div className="mb-6 overflow-hidden rounded-[12px] border border-amber-200 bg-amber-50/50">
                    <div className="border-b border-amber-200/80 px-5 py-3 text-[12px] font-bold uppercase tracking-[0.08em] text-amber-900/70">
                      Quote Sheet cross-check
                    </div>
                    {parity.rows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between border-b border-amber-100 px-5 py-2.5 text-[12.5px] last:border-b-0"
                      >
                        <span className="text-gray-700">{row.label}</span>
                        <span className="text-right">
                          <span className="block font-semibold text-gray-800">£{row.actual.toFixed(2)}</span>
                          {row.expected != null ? (
                            <span className="text-[11px] text-amber-800/75">
                              target £{row.expected.toFixed(2)}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="mb-6 overflow-hidden rounded-[12px] border border-[#e3e6e4]">
                  <div className="flex items-center justify-between border-b border-[#f0f0f0] bg-[#fafafa] px-5 py-3">
                    <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-[#7c8a82]">
                      Snapshot
                    </span>
                    <span className="text-[12px] text-gray-400">
                      {data.quoteVersion || 'V1'}
                      {fin.rateParts
                        ? ` · ${fin.rateParts.vessel} · ${fin.rateParts.weeklyPeriod} · ${fin.rateParts.dayPeriod}`
                        : ''}
                    </span>
                  </div>
                  {(
                    [
                      ['Total to WEOTT', fin.baseCost],
                      [`Margin (${(fin.margin * 100).toFixed(1)}%)`, fin.marginAmount],
                      ...(fin.discountAmount > 0
                        ? ([[`Repeat Client Discount (${(fin.discountPercent * 100).toFixed(1)}%)`, -fin.discountAmount]] as [string, number][])
                        : []),
                      ...(fin.clientDiscountAmount > 0
                        ? ([[`Client Discount (${(fin.clientDiscountPercent * 100).toFixed(1)}%)`, -fin.clientDiscountAmount]] as [string, number][])
                        : []),
                      [
                        `Agent Commission${fin.commissionPercent > 0 ? ` (${(fin.commissionPercent * 100).toFixed(1)}%)` : ''}`,
                        fin.commissionAmount,
                      ],
                      ['Updated Profit', fin.updatedProfit],
                      ['Cost to client (exc VAT)', fin.costToClient],
                      ['VAT (20%)', fin.vat],
                      ['Grand total (inc. VAT)', fin.grand],
                    ] as [string, number][]
                  ).map(([label, val]) => (
                    <div
                      key={label}
                      className={`flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3 text-[13px] last:border-b-0 ${
                        label.startsWith('Grand total')
                          ? 'bg-[#fafafa] font-bold text-slate-800'
                          : 'text-gray-600'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="font-semibold text-slate-800">{formatFinMoney(label, val)}</span>
                    </div>
                  ))}
                </div>

                <div className="mb-6">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#7c8a82]">
                      Cost lines
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCostSheetCsv({
                          form: financeInput,
                          title: `${data.eventType || 'Quote'} ${data.quoteVersion || 'V1'}`,
                          filename: `${quoteLead?.referenceNumber || 'quote'}-${data.quoteVersion || 'V1'}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#e3e6e4] bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:border-[#FF5A45]/40"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download cost sheet
                    </button>
                  </div>
                  <CostSectionAccordion
                    lines={fin.lines || []}
                    sectionTotals={fin.sectionTotals}
                    defaultOpen={['catering', 'entertainment']}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setQuoteDetailsOpen(true)}
                  className="mb-6 flex w-full items-center justify-between rounded-[12px] border border-[#e3e6e4] bg-white px-5 py-4 text-left transition-colors hover:border-[#FF5A45]/50 hover:bg-[#FFF1F0]/40"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#f0fdf5]">
                      <Eye className="h-4.5 w-4.5 text-[#00e676]" />
                    </div>
                    <div>
                      <p className="text-[13px] font-semibold text-gray-800">View quote details</p>
                      <p className="text-[12px] text-gray-400">
                        {(fin.lines || []).length} cost lines · section roll-up · £/guest
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-gray-300" />
                </button>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    data-testid="btn-amend-quote"
                    onClick={amendQuoteFromStep6}
                    className="flex w-full items-center justify-center rounded-[12px] bg-black px-4 py-4 text-[13px] font-bold text-white transition-colors hover:bg-[#1a1a1a]"
                  >
                    Amend Quote
                  </button>
                  <button
                    type="button"
                    data-testid="btn-share-for-approval"
                    disabled={step6Sharing}
                    onClick={() => void openStep6ShareForApproval()}
                    className="flex w-full items-center justify-center gap-2 rounded-[12px] bg-blue-600 px-4 py-4 text-[13px] font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-70"
                  >
                    <Share2 className="h-4 w-4" strokeWidth={2.5} />
                    {step6Sharing ? 'Preparing…' : 'Share for Approval'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-approve-cost"
                    disabled={!data.costApproved && costApprovalBlocked(parity, sheetTargets)}
                    onClick={approveAndContinueFromStep6}
                    className={`flex w-full items-center justify-center gap-2 rounded-[12px] px-4 py-4 text-[13px] font-bold transition-colors ${
                      data.costApproved
                        ? 'bg-[#00e676] text-[#0b1f14] shadow-[0_0_18px_rgba(0,230,118,0.35)] hover:bg-[#00d66c]'
                        : costApprovalBlocked(parity, sheetTargets)
                          ? 'cursor-not-allowed border border-amber-200 bg-amber-50/80 text-amber-900/80'
                          : 'bg-amber-500 text-white hover:bg-amber-600'
                    }`}
                  >
                    {data.costApproved ? (
                      <>
                        <Check className="h-4 w-4" strokeWidth={3} />
                        Approve and continue
                      </>
                    ) : (
                      'Approve and continue'
                    )}
                  </button>
                </div>
                <p className="mt-2 text-center text-[11.5px] text-gray-400">
                  {data.costApproved
                    ? 'Approved — continue to Proposal Pack'
                    : 'Amend figures, share for a peer review, or self-approve to open Proposal Pack'}
                </p>
                {errorMessage && step === 6 && !data.costApproved ? (
                  <p className="mt-3 rounded-[10px] border border-[#FFE0DC] bg-[#FFF1F0] px-4 py-2.5 text-center text-[12px] font-semibold text-[#E22A12]">
                    {errorMessage}
                  </p>
                ) : null}
              </motion.div>
            )}

            {/* STEP 7 — Proposal Pack (templates + inserts) */}
            {step === 7 && (
              <motion.div
                key="step7-pack"
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                {pendingPrefillConfirms.length > 0 ? (
                  <div className="mb-6 flex flex-col gap-3 rounded-[12px] border border-blue-200 bg-blue-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-[13px] font-semibold text-blue-900">
                        {pendingPrefillConfirms.length} auto-suggestion
                        {pendingPrefillConfirms.length === 1 ? '' : 's'} awaiting confirm
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-blue-700/90">
                        Click each blue item or confirm all to match the gold proposal pack.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="btn-confirm-all-prefill"
                      onClick={confirmAllPrefilledSuggestions}
                      className="shrink-0 rounded-full bg-blue-600 px-5 py-2.5 text-[12px] font-bold text-white shadow-sm transition-colors hover:bg-blue-700"
                    >
                      Confirm all ({pendingPrefillConfirms.length})
                    </button>
                  </div>
                ) : null}
                <p className={sectionLabelCls}>Proposal Type</p>
                <div className="mb-7 flex gap-3">
                  {(['corporate', 'wedding'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        if (data.proposalCategory === cat) return;
                        templateManualRef.current = false;
                        setShowAllTemplates(false);
                        clearPrefill('proposalCategory');
                        setData((prev) => ({
                          ...prev,
                          proposalCategory: cat,
                        }));
                      }}
                      className={`flex-1 rounded-[10px] border px-4 py-3.5 text-[13px] font-semibold capitalize transition-colors ${
                        data.proposalCategory === cat
                          ? prefilledKeys.has('proposalCategory')
                            ? `border-blue-400 bg-blue-50 text-blue-900 ${PREFILL_INPUT_CLS}`
                            : 'border-[#FF5A45] bg-[#FFF1F0] text-[#E22A12]'
                          : 'border-[#e3e6e4] text-gray-600 hover:border-[#FF5A45]/40'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="mb-7">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label className={fieldLabelCls}>
                      Itinerary
                      <span title="Auto-filled from Schedule Timings — edit freely; auto-updates pause until you reset">
                        <HelpCircle className="h-3.5 w-3.5 text-[#7c8a82]" />
                      </span>
                    </label>
                    {!data.proposalTimingsAuto ? (
                      <button
                        type="button"
                        onClick={() => {
                          setData((prev) => ({
                            ...prev,
                            proposalTimingsAuto: true,
                            proposalTimingsNotes: buildItineraryProposalText(prev),
                          }));
                        }}
                        className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#FF5A45] hover:underline"
                      >
                        Reset from schedule
                      </button>
                    ) : (
                      <span className="text-[11px] text-gray-400">Auto from schedule</span>
                    )}
                  </div>
                  <textarea
                    value={data.proposalTimingsNotes}
                    onChange={(e) => {
                      setData((prev) => ({
                        ...prev,
                        proposalTimingsNotes: e.target.value,
                        proposalTimingsAuto: false,
                      }));
                    }}
                    rows={6}
                    className={`${inputCls} min-h-[140px] resize-y font-mono text-[12px] leading-relaxed`}
                  />
                  <p className="mt-1.5 text-[11.5px] text-gray-400">
                    Flows into the proposal pack itinerary block. Editing here stops auto-updates until you reset.
                  </p>
                </div>

                <p className={sectionLabelCls}>Proposal Template</p>
                <div className="mb-7">
                  <p className="mb-3 text-[11.5px] text-gray-400">
                    {templateCatalog.count} templates indexed for {data.proposalCategory} — blue glow = auto-selected; click to confirm (green glow).
                  </p>
                  {prefilledKeys.has('templateId') && templateResolution.templateId && !confirmedKeys.has('templateId') ? (
                    <p className="mb-3 rounded-[8px] border border-blue-200 bg-blue-50/80 px-3 py-2 text-[11.5px] text-blue-800">
                      Suggested from event data:{' '}
                      <span className="font-semibold">{templateResolution.eventTypeUsed || data.eventType}</span>
                      {templateResolution.slotUsed ? (
                        <>
                          {' '}
                          · slot <span className="font-semibold">{templateResolution.slotUsed.replace(/_/g, ' ')}</span>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                  <div className="space-y-2">
                    {templatesVisible.map((t) => {
                      const selected = data.templateId === t.id;
                      const prefilled = prefilledKeys.has('templateId') && selected;
                      const confirmed = confirmedKeys.has('templateId') && selected;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            if (selected && prefilled && !confirmed) {
                              confirmKey('templateId');
                              return;
                            }
                            if (selected && confirmed) return;
                            if (selected && !prefilled) return;
                            templateManualRef.current = true;
                            clearPrefill('templateId');
                            setData((prev) => ({ ...prev, templateId: t.id }));
                          }}
                          className={`flex w-full items-center justify-between rounded-[10px] border px-4 py-3.5 text-left text-[13px] transition-all ${
                            selected
                              ? confirmed && prefilled
                                ? `${PREFILL_CONFIRMED_SURFACE} ${PREFILL_CONFIRMED_CLS}`
                                : prefilled
                                  ? `border-blue-400 bg-blue-50/80 font-semibold text-blue-900 ${PREFILL_BLUE_GLOW_CLS}`
                                  : 'border-[#FF5A45] bg-[#FFF1F0] font-semibold text-[#E22A12]'
                              : 'border-[#e3e6e4] text-gray-600 hover:border-[#FF5A45]/40'
                          }`}
                        >
                          <span>{templateLabel(t)}</span>
                          {selected && confirmed && prefilled ? (
                            <Check className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} />
                          ) : prefilled && selected && !confirmed ? (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Confirm</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  {prefilledKeys.has('templateId') && !showAllTemplates && availableTemplates.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setShowAllTemplates(true)}
                      className="mt-2 text-[12px] font-semibold text-blue-700 hover:underline"
                    >
                      Show all {availableTemplates.length} templates…
                    </button>
                  ) : null}
                  {(() => {
                    const selected = availableTemplates.find((t) => t.id === data.templateId);
                    if (!selected || !data.eventType) return null;
                    const et = data.eventType.toLowerCase();
                    const tet = (selected.event_type || '').toLowerCase();
                    const mismatch = et && tet && !et.includes(tet) && !tet.includes(et);
                    if (!mismatch) return null;
                    return (
                      <p className="mt-2 rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                        Template “{selected.event_type}” does not match event type “{data.eventType}”.
                        Cover hero copy may look wrong (e.g. Engagement Celebration vs Social Gathering).
                      </p>
                    );
                  })()}
                </div>

                <p className={sectionLabelCls}>Inserts</p>
                <p className="mb-3 text-[11.5px] text-gray-400">
                  {insertCatalog.count} inserts indexed — vessel and staff ({insertCatalog.byKind.get('vessel')?.length || 0} vessel ·{' '}
                  {insertCatalog.byKind.get('staff')?.length || 0} staff).
                </p>
                <div
                  className={`mb-4 flex items-center justify-between rounded-[10px] border border-[#e3e6e4] p-4 ${
                    prefilledKeys.has('requiresInserts') && data.requiresInserts
                      ? confirmedKeys.has('requiresInserts')
                        ? `${PREFILL_CONFIRMED_SURFACE} ${PREFILL_CONFIRMED_CLS}`
                        : PREFILL_BLUE_GLOW_CLS
                      : ''
                  }`}
                >
                  <div>
                    <p className="text-[13px] font-semibold text-gray-800">Does this proposal require inserts?</p>
                    <p className="text-[12px] text-gray-400">Vessel profile and staff page…</p>
                  </div>
                  <div className="flex gap-2">
                    {([true, false] as const).map((yes) => (
                      <button
                        key={String(yes)}
                        type="button"
                        onClick={() => {
                          if (data.requiresInserts === yes) {
                            if (yes && prefilledKeys.has('requiresInserts')) confirmKey('requiresInserts');
                            return;
                          }
                          set('requiresInserts', yes);
                          if (!yes) set('selectedInserts', []);
                        }}
                        className={`rounded-full px-4 py-2 text-[12px] font-bold transition-colors ${
                          data.requiresInserts === yes
                            ? prefilledKeys.has('requiresInserts') && yes && !confirmedKeys.has('requiresInserts')
                              ? 'bg-blue-500 text-white ring-2 ring-blue-300'
                              : prefilledKeys.has('requiresInserts') && yes && confirmedKeys.has('requiresInserts')
                                ? 'bg-emerald-500 text-white ring-2 ring-emerald-300'
                                : 'bg-[#FF5A45] text-white'
                            : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                        }`}
                      >
                        {yes ? 'Yes' : 'No'}
                      </button>
                    ))}
                  </div>
                </div>

                {data.requiresInserts && prefilledKeys.has('selectedInserts') && data.selectedInserts.length > 0 ? (
                  <div className="mb-4 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-blue-700">
                      Suggested inserts — click each to confirm
                    </p>
                    {data.selectedInserts.map((id) => {
                      const item = PROPOSAL_INSERTS.find((i) => i.id === id);
                      const confirmed = confirmedKeys.has(`insert:${id}`);
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => confirmInsert(id)}
                          className={`flex w-full items-center justify-between rounded-[10px] border px-4 py-3 text-left text-[12.5px] transition-all ${
                            confirmed
                              ? `${PREFILL_CONFIRMED_SURFACE} ${PREFILL_CONFIRMED_CLS}`
                              : `border-blue-400 bg-blue-50/80 text-blue-900 ${PREFILL_BLUE_GLOW_CLS}`
                          }`}
                        >
                          <span className="min-w-0 break-words pr-2" title={item?.label || id}>{item?.label || id}</span>
                          {confirmed ? (
                            <Check className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} />
                          ) : (
                            <span className="text-[10px] font-bold uppercase text-blue-600">Confirm</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {data.requiresInserts && (
                  <div className="mb-4">
                    <button
                      type="button"
                      onClick={() => setInsertPanelOpen(true)}
                      className="flex w-full items-center justify-between rounded-[10px] border border-[#FF5A45]/35 bg-[#FFF1F0] px-4 py-3.5 text-left transition-colors hover:bg-[#FFE4E0]"
                    >
                      <span className="flex items-center gap-2 text-[13px] font-semibold text-[#E22A12]">
                        <Layers className="h-4 w-4" />
                        {data.selectedInserts.length
                          ? `${data.selectedInserts.length} insert${data.selectedInserts.length > 1 ? 's' : ''} selected`
                          : 'Choose inserts…'}
                      </span>
                      <ChevronDown className="h-4 w-4 text-[#E22A12]" />
                    </button>
                    {data.selectedInserts.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {data.selectedInserts.map((id) => {
                          const item = availableInserts.find((i) => i.id === id);
                          return (
                            <li
                              key={id}
                              className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-[12px] text-gray-700"
                            >
                              <span className="min-w-0 break-words pr-2" title={item?.label || id}>{item?.label || id}</span>
                              <button
                                type="button"
                                onClick={() => toggleInsert(id)}
                                className="text-gray-400 hover:text-[#E22A12]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <p className="mt-2 text-[11px] text-gray-400">
                      {(INSERT_PLACEMENT_RULES as Record<string, string>).vessel ||
                        'Vessel inserts replace page 9; staff replace page 16. River map is in the core template.'}
                    </p>
                    {(() => {
                      const sc = resolveStaffContactFromInsertIds(data.selectedInserts, PROPOSAL_INSERTS);
                      const hasStaff = data.selectedInserts.some(
                        (id) => PROPOSAL_INSERTS.find((i) => i.id === id)?.kind === 'staff',
                      );
                      if (!hasStaff) return null;
                      return (
                        <div className="mt-3 rounded-[10px] border border-[#FF5A45]/25 bg-[#FFF1F0] px-4 py-3 text-[12px] text-[#E22A12]">
                          <span className="font-bold">Staff contact on proposal: </span>
                          {sc.name} · {sc.title}
                        </div>
                      );
                    })()}
                  </div>
                )}
                {errorMessage && step === 7 ? (
                  <p className="mt-3 rounded-[10px] border border-[#FFE0DC] bg-[#FFF1F0] px-4 py-2.5 text-center text-[12px] font-semibold text-[#E22A12]">
                    {errorMessage}
                  </p>
                ) : null}
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Navigation (Cost Approval actions live on the three Step 6 buttons) ── */}
          {step !== 6 ? (
          <div className="mt-11 flex items-center justify-between gap-3">
            {step > 1 || eventCorePage > 0 ? (
              <button
                onClick={retreat}
                className="text-[13px] font-semibold text-gray-400 transition-colors hover:text-gray-700"
              >
                Back
              </button>
            ) : (
              <span />
            )}
            {step < LAST_CONTENT_STEP ? (
              <button
                onClick={advance}
                className="flex items-center gap-2 rounded-full bg-[#FF5A45] px-8 py-3.5 text-[13px] font-bold text-white shadow-sm transition-colors hover:bg-[#F4412A]"
                data-testid="btn-next"
              >
                Next
              </button>
            ) : (
              <button
                onClick={handleSaveQuote}
                data-testid="btn-save-quote"
                className="flex items-center gap-2 rounded-full px-8 py-3.5 text-[13px] font-bold text-white shadow-sm transition-colors hover:brightness-95"
                style={{ backgroundColor: NOTES_BLUE }}
              >
                Save Quote
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          ) : null}
        </div>
      </main>

      {/* ── Right: docked Lead Notes (hidden while a PDF is generating).
          Schedule Timings swaps the cards for proposal timings — same UX. ── */}
      {stage === 'idle' ? (
      <aside
        className={`sticky top-16 z-[110] flex h-[calc(100vh-4rem)] shrink-0 flex-col overflow-hidden transition-[width] duration-300 ${
          isNotesOpen || step === 3 ? 'w-[min(380px,32vw)]' : 'w-14'
        }`}
      >
        {step === 3 ? (
          <ProposalTimingsCard
            timings={{
              embarkation: data.embarkation,
              departure: data.departure,
              returnTime: data.returnTime,
              disembarkation: data.disembarkation,
            }}
            proposalTimingsNotes={data.proposalTimingsNotes}
            isOpen={isNotesOpen || step === 3}
            onToggle={() => setIsNotesOpen((open) => !open)}
            onResetAuto={() => {
              setData((prev) => ({
                ...prev,
                proposalTimingsAuto: true,
                proposalTimingsNotes: buildItineraryProposalText(prev),
              }));
            }}
            onNotesChange={(text) => {
              setData((prev) => ({
                ...prev,
                proposalTimingsNotes: text,
                proposalTimingsAuto: false,
              }));
            }}
          />
        ) : (
          <LeadReferenceCard
            initialEnquiry={data.initialEnquiry}
            updatedEnquiry={data.keyItems}
            progressNotes={data.progressNotes}
            isOpen={isNotesOpen}
            onToggle={() => setIsNotesOpen((open) => !open)}
            onUpdatedEnquiryChange={(value) => set('keyItems', value)}
            onProgressNotesChange={(value) => set('progressNotes', value)}
            leadKey={leadNotesKey}
            leadName={quoteLead?.name}
            referenceNumber={quoteLead?.referenceNumber}
            email={quoteLead?.email}
          />
        )}
      </aside>
      ) : null}

      {/* ── Quote details overlay (Cost Approval step) ── */}
      <AnimatePresence>
        {quoteDetailsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0b0f0d]/55 p-4 backdrop-blur-sm"
            onClick={() => setQuoteDetailsOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Quote details"
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="relative max-h-[85vh] w-full max-w-[560px] overflow-hidden rounded-[20px] bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-4">
                <div>
                  <p className="text-[15px] font-bold text-gray-800">Quote details</p>
                  <p className="text-[12px] text-gray-400">
                    {data.eventType || 'Event'} · {data.vesselType[0] || 'Vessel TBC'} ·{' '}
                    {data.guestCount || '—'} guests
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuoteDetailsOpen(false)}
                  className="rounded-full border border-[#e3e6e4] p-2 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
                  aria-label="Close quote details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[calc(85vh-140px)] overflow-y-auto px-5 py-4">
                <div className="mb-4 grid grid-cols-2 gap-2 text-[12px] text-gray-600">
                  <div className="rounded-[10px] bg-[#fafafa] px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#7c8a82]">Version</p>
                    <p className="font-semibold text-gray-800">{data.quoteVersion || 'V1'}</p>
                  </div>
                  <div className="rounded-[10px] bg-[#fafafa] px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#7c8a82]">Period</p>
                    <p className="font-semibold text-gray-800">
                      {(data.weeklyPeriod || fin.rateParts?.weeklyPeriod || '—') +
                        ' · ' +
                        (data.dayPeriod || fin.rateParts?.dayPeriod || '—')}
                    </p>
                  </div>
                  {displayQuoteKeyItems(data) ? (
                    <div className="col-span-2 rounded-[10px] bg-[#fafafa] px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#7c8a82]">Key items</p>
                      <p className="font-semibold text-gray-800" data-testid="quote-details-key-items">{displayQuoteKeyItems(data)}</p>
                    </div>
                  ) : null}
                </div>

                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[#7c8a82]">
                  Cost lines
                </p>
                <div className="mb-5" data-testid="quote-details-cost-lines">
                  <CostSectionAccordion
                    lines={fin.lines || []}
                    sectionTotals={fin.sectionTotals}
                    defaultOpen={['catering', 'entertainment', 'beverages']}
                  />
                </div>

                <div className="overflow-hidden rounded-[10px] border border-[#e3e6e4]">
                  {(
                    [
                      ['Total to WEOTT', fin.baseCost],
                      [`Margin (${(fin.margin * 100).toFixed(1)}%)`, fin.marginAmount],
                      ...(fin.discountAmount > 0
                        ? ([[`Repeat discount`, -fin.discountAmount]] as [string, number][])
                        : []),
                      ...(fin.clientDiscountAmount > 0
                        ? ([[`Client discount`, -fin.clientDiscountAmount]] as [string, number][])
                        : []),
                      ...(fin.commissionAmount > 0
                        ? ([[`Commission`, fin.commissionAmount]] as [string, number][])
                        : []),
                      ['Updated profit', fin.updatedProfit],
                      ['Cost to client (exc VAT)', fin.costToClient],
                      ['VAT', fin.vat],
                      ['£ / guest (exc / inc)', null as unknown as number],
                    ] as [string, number | null][]
                  ).map(([label, val]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between border-b border-[#f0f0f0] px-4 py-2.5 text-[12.5px] text-gray-600 last:border-b-0"
                    >
                      <span>{label}</span>
                      <span className="font-semibold text-slate-800">
                        {val == null
                          ? `£${fin.costPerGuestExc.toFixed(2)} / £${fin.costPerGuestInc.toFixed(2)}`
                          : formatFinMoney(label, val)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between bg-[#FF5A45] px-4 py-3 text-[13px] font-black text-white">
                    <span>Grand total (inc. VAT)</span>
                    <span className="text-white">{formatGbpPounds(fin.grand)}</span>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#f0f0f0] px-5 py-4">
                <button
                  type="button"
                  data-testid="btn-approve-cost-overlay"
                  onClick={approveAndContinueFromStep6}
                  className="flex w-full items-center justify-center gap-2 rounded-[12px] bg-[#FF5A45] px-5 py-3.5 text-[13px] font-bold text-white transition-colors hover:bg-[#F4412A]"
                >
                  <Check className="h-4 w-4" strokeWidth={3} />
                  Approve &amp; continue to Proposal Pack
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {step6ShareQuote ? (
        <QuoteShareButtons
          quote={step6ShareQuote}
          copied={step6ShareCopied}
          onShare={(channel, quote) => void shareStep6Quote(channel, quote)}
          open={step6ShareOpen}
          onClose={() => setStep6ShareOpen(false)}
          hideTrigger
        />
      ) : null}

      {/* ── Right-edge hover image preview (from settings, per selected/hovered option) ── */}
      <AnimatePresence>
        {previewImg && previewOption && (
          <motion.div
            key={`${previewField}-${previewOption}`}
            initial={{ x: 200, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 200, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 28 }}
            className="pointer-events-none fixed right-0 top-1/2 z-40 h-[220px] w-[220px] -translate-y-1/2 overflow-hidden shadow-2xl"
          >
            <img src={previewImg} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-3">
              <p className="text-[11px] font-bold text-white/90 leading-snug">{previewOption}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Generation overlay: large animated card with color-coded stages and a live data-integrity checklist ── */}
      <AnimatePresence>
        {stage !== 'idle' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0f0d]/60 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 300, damping: 26 }}
              className="relative w-[560px] overflow-hidden rounded-[28px] bg-white shadow-2xl"
            >
              {/* Top progress bar — fills and shifts color as each stage completes */}
              <div className="h-1.5 w-full bg-gray-100">
                <motion.div
                  className="h-full"
                  animate={{
                    width:
                      stage === 'error'
                        ? '100%'
                        : `${((STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]) + 1) / STAGE_ORDER.length) * 100}%`,
                    backgroundColor: STAGE_META[stage as keyof typeof STAGE_META].color,
                  }}
                  transition={{ duration: 0.5, ease: 'easeOut' }}
                />
              </div>

              <div className="grid grid-cols-[1.1fr_1fr]">
                {/* ── Left: animated stage icon + label ── */}
                <div className="relative flex flex-col items-center justify-center overflow-hidden px-8 py-12">
                  {/* Ambient pulsing rings behind the icon, tinted to the current stage color */}
                  {stage !== 'error' && (
                    <>
                      <motion.div
                        key={`ring1-${stage}`}
                        className="absolute h-40 w-40 rounded-full"
                        style={{ backgroundColor: `${STAGE_META[stage as keyof typeof STAGE_META].color}12` }}
                        animate={{ scale: [1, 1.35, 1], opacity: [0.6, 0.15, 0.6] }}
                        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                      />
                      <motion.div
                        key={`ring2-${stage}`}
                        className="absolute h-28 w-28 rounded-full"
                        style={{ backgroundColor: `${STAGE_META[stage as keyof typeof STAGE_META].color}1f` }}
                        animate={{ scale: [1, 1.2, 1], opacity: [0.7, 0.25, 0.7] }}
                        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
                      />
                    </>
                  )}

                  <div className="relative z-10 mb-6 flex h-20 w-20 items-center justify-center">
                    {stage === 'error' ? (
                      <div
                        className="flex h-20 w-20 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${STAGE_META.error.color}18` }}
                      >
                        <AlertTriangle className="h-9 w-9" style={{ color: STAGE_META.error.color }} />
                      </div>
                    ) : (
                      <FluidFillCircle
                        percent={genPercent}
                        color={STAGE_META[stage as keyof typeof STAGE_META].color}
                        size={80}
                      />
                    )}
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={stage}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.25 }}
                      className="relative z-10 flex flex-col items-center text-center"
                    >
                      <p className="text-[17px] font-bold text-gray-800">
                        {stage === 'error' ? errorMessage || STAGE_META.error.label : STAGE_META[stage as keyof typeof STAGE_META].label}
                      </p>
                      <p className="mt-1.5 max-w-[240px] text-[12px] leading-relaxed text-gray-400">
                        {stage === 'error' ? STAGE_META.error.sub : STAGE_META[stage as keyof typeof STAGE_META].sub}
                      </p>
                    </motion.div>
                  </AnimatePresence>

                  {stage === 'error' && (
                    <div className="relative z-10 mt-7 flex items-center justify-center gap-3">
                      <button
                        onClick={() => setStage('idle')}
                        className="flex items-center gap-1.5 rounded-full border border-[#e3e6e4] px-4 py-2 text-[12.5px] font-semibold text-gray-500 transition-colors hover:bg-gray-50"
                      >
                        <X className="h-3.5 w-3.5" /> Close
                      </button>
                      <button
                        onClick={handleGenerate}
                        className="rounded-full bg-[#FF5A45] px-5 py-2 text-[12.5px] font-bold text-white transition-colors hover:bg-[#F4412A]"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>

                {/* ── Right: data-integrity checklist + live order snapshot ── */}
                <div className="flex flex-col gap-6 border-l border-gray-100 bg-[#FAFBF9] px-7 py-9">
                  <div>
                    <p className="mb-3 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#7c8a82]">
                      Data Integrity
                    </p>
                    <div className="flex flex-col gap-3">
                      {INTEGRITY_STEPS.map(({ key, label }) => {
                        const reached =
                          stage !== 'error' && STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]) >= STAGE_ORDER.indexOf(key);
                        return (
                          <div key={key} className="flex items-center gap-2.5">
                            <motion.div
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                              animate={{
                                backgroundColor: reached ? STAGE_META[key].color : '#e5e7eb',
                                scale: 1,
                              }}
                              transition={{ duration: 0.28, ease: 'easeOut' }}
                            >
                              {reached && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                            </motion.div>
                            <span
                              className={`text-[12.5px] transition-colors ${
                                reached ? 'font-semibold text-gray-700' : 'text-gray-400'
                              }`}
                            >
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live snapshot of the exact figures being sent, so nothing looks altered in transit */}
                  <div className="rounded-[14px] border border-gray-100 bg-white p-4">
                    <p className="mb-2.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#7c8a82]">
                      Quote Snapshot
                    </p>
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1.5 text-[12px]">
                      <span className="text-gray-400">Vessel</span>
                      <span className="font-semibold leading-snug text-gray-700 break-words">
                        {data.vesselType.join(', ') || '—'}
                      </span>
                      <span className="text-gray-400">Event</span>
                      <span className="font-semibold leading-snug text-gray-700 break-words">
                        {data.eventType || '—'}
                      </span>
                      <span className="text-gray-400">Guests</span>
                      <span className="font-semibold text-gray-700">{data.guestCount || '—'}</span>
                      <span className="text-gray-400">Base Cost</span>
                      <span className="font-semibold text-slate-800">£{fin.baseCost.toFixed(2)}</span>
                      <span className="border-t border-gray-100 pt-1.5 text-gray-500">Grand Total</span>
                      <span className="border-t border-gray-100 pt-1.5 font-black text-slate-800">
                        {formatGbpPounds(fin.grand)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Insert picker overlay card */}
      <AnimatePresence>
        {insertPanelOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0b0f0d]/55 backdrop-blur-sm"
            onClick={() => setInsertPanelOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="relative flex max-h-[80vh] w-[520px] flex-col overflow-hidden rounded-[20px] bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-4">
                <div>
                  <p className="text-[15px] font-bold text-[#101a15]">Available inserts</p>
                  <p className="text-[11.5px] text-gray-400">Select one or more — placement follows catalog rules</p>
                </div>
                <button
                  type="button"
                  onClick={() => setInsertPanelOpen(false)}
                  className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex gap-2 border-b border-[#f0f0f0] px-5 py-3">
                {(['all', 'vessel', 'staff'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setInsertKindFilter(k)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold capitalize ${
                      insertKindFilter === k ? 'bg-[#FF5A45] text-white' : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <ul className="flex-1 overflow-y-auto px-3 py-2">
                {(() => {
                  const filtered = availableInserts.filter(
                    (i) => insertKindFilter === 'all' || i.kind === insertKindFilter,
                  );
                  const suggestedSet = new Set(data.selectedInserts);
                  const visible =
                    showAllInsertsPanel || !prefilledKeys.has('selectedInserts')
                      ? filtered
                      : filtered.filter((i) => suggestedSet.has(i.id));
                  return (
                    <>
                      {!showAllInsertsPanel && prefilledKeys.has('selectedInserts') && filtered.length > visible.length ? (
                        <li className="mb-2 px-1">
                          <button
                            type="button"
                            onClick={() => setShowAllInsertsPanel(true)}
                            className="w-full rounded-[8px] border border-blue-200 bg-blue-50 px-3 py-2 text-left text-[12px] font-semibold text-blue-800"
                          >
                            Show all {filtered.length} inserts in catalog…
                          </button>
                        </li>
                      ) : null}
                      {visible.map((ins) => {
                        const on = data.selectedInserts.includes(ins.id);
                        const suggested = prefilledKeys.has('selectedInserts') && suggestedSet.has(ins.id);
                        const confirmed = confirmedKeys.has(`insert:${ins.id}`);
                        return (
                          <li key={ins.id}>
                            <button
                              type="button"
                              onClick={() => {
                                if (on && suggested && !confirmed) confirmInsert(ins.id);
                                else toggleInsert(ins.id);
                              }}
                              className={`mb-1 flex w-full items-start gap-3 rounded-[10px] px-3 py-2.5 text-left transition-all ${
                                on
                                  ? confirmed
                                    ? `bg-emerald-50/90 ${PREFILL_CONFIRMED_CLS}`
                                    : suggested
                                      ? `bg-blue-50/80 ${PREFILL_BLUE_GLOW_CLS}`
                                      : 'bg-[#FFF1F0]'
                                  : 'hover:bg-gray-50'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  on ? 'border-[#FF5A45] bg-[#FF5A45] text-white' : 'border-gray-300'
                                }`}
                              >
                                {on && <Check className="h-3 w-3" strokeWidth={3} />}
                              </span>
                              <span className="min-w-0">
                                <span className="block text-[12.5px] font-semibold text-gray-800">{ins.label}</span>
                                <span className="mt-0.5 block text-[10.5px] text-gray-400">
                                  {ins.kind}
                                  {ins.season ? ` · ${ins.season}` : ''}
                                  {ins.slot ? ` · ${ins.slot}` : ''}
                                  {ins.dancefloor ? ' · dancefloor' : ''}
                                  {suggested && !confirmed ? ' · click to confirm' : ''}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </>
                  );
                })()}
              </ul>
              <div className="border-t border-[#f0f0f0] px-5 py-3">
                <button
                  type="button"
                  onClick={() => setInsertPanelOpen(false)}
                  className="w-full rounded-full bg-[#FF5A45] py-2.5 text-[13px] font-bold text-white"
                >
                  Done · {data.selectedInserts.length} selected
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default Forms;
