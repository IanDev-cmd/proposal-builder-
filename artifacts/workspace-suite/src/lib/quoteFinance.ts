/**
 * Quote finance — locked to Meera's email rules (16 Dec 2026), not the raw sheet cell.
 *
 * Hours: departure → disembarkation. Embarkation is not billed.
 * Financial multipliers use billable hours = max(actual hours, 4).
 * Proposal/PDF itinerary text still shows the actual event duration.
 * YES line = Cost Mother rate × multiplier on those billable hours:
 *   vessel / BG music / contingency staff / additional chefs / videographer / security → × hours
 *   menus / cutlery / prosecco / wifi / dessert treat table / wine tasting → × guests
 *   unlimited drinks (incl. prosecco) → × guests × hours
 *   event decor / table linen → × tables
 *   delivery, own food, set fees, admin → set
 *   Event Manager → × (hours + 4)
 *   Event Coordinator, chefs, catering assistants → × (hours + 3)
 * Contingency = subtotal × 0.0225. WEOTT cost stays in pence.
 * Margin, client pre-VAT, VAT and grand total round to the nearest pound.
 *
 * Repeat-client discount reduces the client pre-VAT price.
 * Client discount and agent commission come off profit only.
 * Commission is a percent of the pre-VAT total after the repeat discount.
 *
 * Rates: live Cost Mother catalog, or the 2026 snapshot when that catalog has not loaded.
 * Flask /generate must NOT recalculate — pass-through only.
 * The independent check is Finance.gs. It emails the developer. It does not toast.
 */

import {
  CONTINGENCY_RATE,
  MIN_BILLABLE_HOURS,
  STAFF_HOURS_BUFFER,
  VAT_RATE,
} from '@/lib/quoteCatalogBindings.generated';
import { weekdayIndex } from '@/lib/calendarWhen';
import {
  getQuoteLines,
  defaultSelectedLineIds,
  type CatalogLine,
} from '@/lib/quoteBuilderCatalog';
import {
  buildRateParts,
  lookupMinMargin,
  lookupUnitRate,
  type RateKeyParts,
} from '@/lib/costMotherLookup';
import { formatProposalRef, formatEventDateForProposal } from '@/lib/goldScenarioCover';
import type { PackageWordingColumns } from '@/lib/goldPackageWording';
import { formatEventTimingsPayload, itineraryHours, timingFieldsFromItinerary } from '@/lib/proposalTimings';
import { isQuoteInstructionKeyItems } from '@/lib/quoteKeyItems';
import { fullStaffName } from '@/lib/staffContacts';
import { formatPhoneDisplay, staffPhoneSlots } from '@/lib/phoneFormat';

/** Section 11 default is billed hours + STAFF_HOURS_BUFFER. Event Manager uses its own staffBuffer. */
export { CONTINGENCY_RATE, MIN_BILLABLE_HOURS, STAFF_HOURS_BUFFER, VAT_RATE };
export const NEW_CLIENT_MARGIN = 0.25;

/** @deprecated Prefer Cost Mother line catalogue — kept for PDF upgrade ids. */
export const UPGRADES: { label: string; price: number; type: 'flat' | 'perGuest'; id: string }[] = [
  { label: 'Live DJ', price: 500, type: 'flat', id: 'live_dj' },
  { label: 'Saxophonist', price: 550, type: 'flat', id: 'saxophonist' },
  { label: 'Karaoke', price: 550, type: 'flat', id: 'karaoke' },
  { label: 'Photo Booth', price: 650, type: 'flat', id: 'photo_booth' },
  { label: 'Close-up Magician', price: 700, type: 'flat', id: 'close_up_magician' },
  { label: 'Branded Vessel Flag', price: 150, type: 'flat', id: 'branded_vessel_flag' },
  { label: 'Acoustic Artist', price: 650, type: 'flat', id: 'acoustic_artist' },
  { label: 'Jazz and Sax Duo', price: 650, type: 'flat', id: 'jazz_sax_duo' },
  { label: 'Additional Hour on Board', price: 650, type: 'flat', id: 'extra_hour' },
  { label: 'Casino Table with Croupier', price: 700, type: 'flat', id: 'casino_table' },
  { label: 'Social Media Highlight Reel', price: 450, type: 'flat', id: 'social_highlight_reel' },
  { label: 'Mingling Tour Guide', price: 420, type: 'flat', id: 'mingling_guide' },
  { label: 'Bespoke Logo Bunting', price: 230, type: 'flat', id: 'logo_bunting' },
  { label: 'Unlimited Drinks (4 hrs)', price: 50, type: 'perGuest', id: 'unlimited_drinks' },
  { label: 'Drink Tokens', price: 7.5, type: 'perGuest', id: 'drink_tokens' },
  { label: 'Street Food Upgrade', price: 3.5, type: 'perGuest', id: 'street_food_upgrade' },
];

export type BespokeLine = { id: string; label: string; amount: number; enabled: boolean };

export type QuoteFormInput = {
  vesselType: string[];
  eventType: string;
  eventDate: string;
  guestCount: string;
  embarkation: string;
  departure: string;
  returnTime: string;
  disembarkation: string;
  menuType: string[];
  repeatClient: boolean;
  /**
   * Repeat-client discount. Reduces the client pre-VAT price.
   * The repeat-client switch is the master: off ignores a leftover percent.
   * Older quotes stored this percent in discountPercent. That still counts
   * when repeatDiscountPercent was never saved.
   */
  applyRepeatDiscount?: boolean;
  repeatDiscountPercent?: string;
  /**
   * Discretionary client discount. Off profit only. Does not change the client price.
   * Explicit false ignores any leftover discountPercent.
   */
  applyClientDiscount?: boolean;
  totalCost: string;
  /** Typed margin, e.g. "25". Used when marginOverride was not copied onto a saved quote. */
  marginPercent?: string;
  /** True while Base Cost is the line rollup. A stored totalCost is then display-only. */
  baseCostAuto?: boolean;
  /** Legacy upgrade labels — display only; ticks on Cost Lines are the cost source. */
  selectedUpgrades: string[];
  agentReferral?: boolean;
  marginOverride?: number | null;
  dateFlexible?: boolean;
  weeklyPeriod?: string;
  dayPeriod?: string;
  groupBracket?: string;
  noOfTables?: string;
  guestCountHigh?: string;
  keyItems?: string;
  quoteVersion?: string;
  /** Cost Mother line ids (YES). */
  selectedLineIds?: string[];
  /** Manual Section 7 amounts. */
  bespokeLines?: BespokeLine[];
  /**
   * Optional per-label amount overrides (Quote Sheet formula drift).
   * When set, that label uses the override instead of rate × multiplier.
   */
  lineAmountOverrides?: Record<string, number>;
  /** Discretionary client discount (0–100). Percent of the post-repeat pre-VAT total, off profit only. */
  discountPercent?: string;
  /** Agent commission (0–100). Percent of the post-repeat pre-VAT total, off profit only. Blank while the agent switch is on is 10%. */
  commissionPercent?: string;
};

/**
 * Cost Mother bills these by the hour. The catalogue had them on the staff buffer.
 * Videographer and Security stay on hours. Dessert table and wine tasting stay on guests.
 */
const LOCKED_LINE_MULTIPLIER: Record<string, CatalogLine['multiplier']> = {
  staff_videographer: 'hours',
  staff_security_x_1: 'hours',
  entertainment_dessert_treat_table_combination_of_sweet_and_dessert_treats: 'guests',
  entertainment_wine_tasting: 'guests',
};

function lineMultiplier(line: CatalogLine): CatalogLine['multiplier'] {
  return LOCKED_LINE_MULTIPLIER[line.id] ?? line.multiplier;
}

export function isEventDateTbc(eventDate: string, dateFlexible?: boolean): boolean {
  if (dateFlexible) return true;
  const value = String(eventDate || '');
  return !value.trim() || /tbc/i.test(value);
}

export function isWeekendOrPeak(eventDate: string, _dateFlexible?: boolean): boolean {
  const day = weekdayIndex(eventDate);
  return day === 0 || day === 5 || day === 6;
}

/** Hours from departure → disembarkation. Never includes the 15-minute embark buffer. */
export function eventHours(
  data: Pick<QuoteFormInput, 'embarkation' | 'departure' | 'returnTime' | 'disembarkation'>,
): number {
  return itineraryHours(data);
}

/** Pricing hours: a timed event shorter than 4 hours is billed as 4. Unreadable clocks stay 0. */
export function billableHours(actualHours: number): number {
  if (!(actualHours > 0)) return 0;
  return Math.max(actualHours, MIN_BILLABLE_HOURS);
}

export function money(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Client-facing totals — nearest whole pound, matching Cost Mother display. */
export function pound(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n + Number.EPSILON);
}

export function resolveSelectedLineIds(data: QuoteFormInput): string[] {
  const wedding = /wedding|engagement/i.test(data.eventType || '');
  // Honour the UI ticks exactly. Do not add catering menus from menuType — that
  // made Section 2's header include unchecked lines (walkthrough £2.9k vs £7.7k).
  const base = Array.isArray(data.selectedLineIds)
    ? [...data.selectedLineIds]
    : defaultSelectedLineIds(data.menuType || [], { wedding });
  return [...new Set(base)];
}

function multiplierValue(line: CatalogLine, hours: number, guests: number, tables: number): number {
  switch (lineMultiplier(line)) {
    case 'vessel_hours':
    case 'hours':
      return hours;
    case 'staff_hours':
      return hours + (line.staffBuffer ?? STAFF_HOURS_BUFFER);
    case 'guests':
      return guests;
    case 'guests_hours':
      return guests * hours;
    case 'tables':
      return Math.max(0, tables);
    case 'set':
      return 1;
    default:
      return 1;
  }
}

export type LineCalc = {
  id: string;
  section: string;
  label: string;
  unitRate: number;
  multiplier: number;
  amount: number;
  note?: string;
};

export function calcSectionLines(data: QuoteFormInput): {
  lines: LineCalc[];
  hours: number;
  guests: number;
  tables: number;
  rateParts: RateKeyParts | null;
  notes: string[];
  sectionTotals: Record<string, number>;
  subtotalBeforeContingency: number;
} {
  const notes: string[] = [];
  const hours = billableHours(eventHours(data));
  const guests = parseFloat(data.guestCount) || 0;
  const tables = parseFloat(data.noOfTables || '') || 0;
  const vesselUi = data.vesselType[0] || '';
  if (!vesselUi) notes.push('No vessel selected — Cost Mother rates need a vessel column');

  const rateParts = vesselUi
    ? buildRateParts({
        vesselUi,
        weeklyPeriod: data.weeklyPeriod,
        dayPeriod: data.dayPeriod,
        groupBracket: data.groupBracket,
        eventDate: data.eventDate,
        dateFlexible: data.dateFlexible,
        embarkation: data.embarkation,
        departure: data.departure,
        guests,
      })
    : null;

  const selected = new Set(resolveSelectedLineIds(data));
  const lines: LineCalc[] = [];
  const sectionTotals: Record<string, number> = {};
  const overrides = data.lineAmountOverrides || {};

  for (const line of getQuoteLines()) {
    if (!selected.has(line.id)) continue;
    if (!rateParts) {
      lines.push({
        id: line.id,
        section: line.section,
        label: line.label,
        unitRate: 0,
        multiplier: 0,
        amount: 0,
        note: 'Missing vessel / rate key',
      });
      continue;
    }
    const overrideAmt = overrides[line.label];
    if (overrideAmt != null && Number.isFinite(overrideAmt)) {
      const amount = Number(overrideAmt);
      lines.push({
        id: line.id,
        section: line.section,
        label: line.label,
        unitRate: amount,
        multiplier: 1,
        amount,
        note: 'Quote Sheet amount override',
      });
      sectionTotals[line.section] = (sectionTotals[line.section] || 0) + amount;
      continue;
    }
    const looked = lookupUnitRate(line.label, rateParts);
    if (looked.rate == null || !(looked.rate > 0)) {
      const note = looked.note || `No rate: ${line.label}`;
      notes.push(note);
      // Keep the row so Cost Lines UI can show "No rate" instead of a silent £0.00.
      lines.push({
        id: line.id,
        section: line.section,
        label: line.label,
        unitRate: 0,
        multiplier: 0,
        amount: 0,
        note,
      });
      continue;
    }
    const mult = multiplierValue(line, hours, guests, tables);
    const amount = looked.rate * mult;
    lines.push({
      id: line.id,
      section: line.section,
      label: line.label,
      unitRate: looked.rate,
      multiplier: mult,
      amount,
      note: looked.note,
    });
    sectionTotals[line.section] = (sectionTotals[line.section] || 0) + amount;
  }

  // Bespoke manual
  for (const b of data.bespokeLines || []) {
    if (!b.enabled || !b.amount) continue;
    const amount = Number(b.amount) || 0;
    lines.push({
      id: b.id,
      section: 'bespoke',
      label: b.label || 'Bespoke',
      unitRate: amount,
      multiplier: 1,
      amount,
    });
    sectionTotals.bespoke = (sectionTotals.bespoke || 0) + amount;
  }

  const subtotalBeforeContingency = lines.reduce((s, l) => s + l.amount, 0);
  return {
    lines,
    hours,
    guests,
    tables,
    rateParts,
    notes,
    sectionTotals,
    subtotalBeforeContingency,
  };
}

export function calcBaseCostNumbers(data: QuoteFormInput) {
  const section = calcSectionLines(data);
  const contingency = section.subtotalBeforeContingency * CONTINGENCY_RATE;
  const total = section.subtotalBeforeContingency + contingency;
  return { ...section, contingency, total };
}

/** Back-compat wrapper used by Forms.tsx. */
export function calcBaseCostBreakdown(data: QuoteFormInput) {
  const b = calcBaseCostNumbers(data);
  const vesselHire = b.sectionTotals.vessel || 0;
  const menuCost = b.sectionTotals.catering || 0;
  const upgradesTotal =
    (b.sectionTotals.entertainment || 0) +
    (b.sectionTotals.beverages || 0) +
    (b.sectionTotals.decor || 0) +
    (b.sectionTotals.decor_table || 0) +
    (b.sectionTotals.bespoke || 0);
  const fixedOps =
    (b.sectionTotals.in_house || 0) +
    (b.sectionTotals.staff || 0) +
    (b.sectionTotals.other || 0) +
    (b.sectionTotals.financial || 0) +
    (b.sectionTotals.catering_equipment || 0) +
    (b.sectionTotals.catering_surcharge || 0);
  return {
    vesselHire,
    hours: b.hours,
    menuCost,
    fixedOps,
    upgradesTotal,
    /** Sections 1–13 + contingency (Section 14) — WEOTT total cost. */
    total: b.total,
    subtotalBeforeContingency: b.subtotalBeforeContingency,
    contingency: b.contingency,
    sectionTotals: b.sectionTotals,
    lines: b.lines,
    rateParts: b.rateParts,
    peak: isWeekendOrPeak(data.eventDate, data.dateFlexible),
    notes: b.notes,
  };
}

export function calcUpgradesTotal(data: QuoteFormInput): number {
  return calcBaseCostBreakdown(data).upgradesTotal;
}

export function marginRateFor(data: QuoteFormInput): number {
  if (data.marginOverride != null && Number.isFinite(data.marginOverride)) {
    return Math.min(1, Math.max(0, data.marginOverride));
  }
  const typed = parseFloat(data.marginPercent ?? '');
  if (String(data.marginPercent ?? '').trim() !== '' && Number.isFinite(typed)) {
    return Math.min(1, Math.max(0, typed / 100));
  }
  const fromMatrix = lookupMinMargin(data.eventType, data.eventDate);
  if (fromMatrix != null) return fromMatrix;
  const et = (data.eventType || '').toLowerCase();
  if (et.includes('transfer')) return 0.1;
  if (et.includes('meeting')) return 0.12;
  return NEW_CLIENT_MARGIN;
}

/**
 * Older quotes stored the repeat-client discount in discountPercent and had no
 * repeatDiscountPercent key. Opening one moves that percent onto the price cut.
 * A quote that already has the new field keeps a discretionary client discount separate.
 */
export function coerceApplyClientDiscount<T extends Record<string, unknown>>(data: T): T {
  const ownsRepeat = Object.prototype.hasOwnProperty.call(data, 'repeatDiscountPercent');
  const oldPct = String(data.discountPercent ?? '').trim();
  if (data.repeatClient && oldPct && !ownsRepeat && data.applyClientDiscount !== false) {
    return {
      ...data,
      applyRepeatDiscount: true,
      repeatDiscountPercent: oldPct,
      applyClientDiscount: false,
      discountPercent: '',
    };
  }
  return data;
}

function typedPercent(raw: string | undefined): number | null {
  if (raw == null || String(raw).trim() === '') return null;
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, n)) / 100;
}

function resolveAdjustments(data: QuoteFormInput): {
  repeatPct: number;
  clientPct: number;
  commissionPct: number;
} {
  const ownsRepeat = Object.prototype.hasOwnProperty.call(data, 'repeatDiscountPercent');
  const repeatField = typedPercent(data.repeatDiscountPercent);
  const discountField = typedPercent(data.discountPercent);
  const useLegacy =
    Boolean(data.repeatClient) &&
    !ownsRepeat &&
    data.applyClientDiscount !== false &&
    data.applyRepeatDiscount !== false &&
    discountField != null;
  const repeatOn =
    Boolean(data.repeatClient) && data.applyRepeatDiscount !== false && (repeatField != null || useLegacy);
  const repeatPct = repeatOn ? (repeatField ?? (useLegacy ? discountField : 0) ?? 0) : 0;
  const clientPct = !useLegacy && data.applyClientDiscount === true ? discountField ?? 0 : 0;
  const explicitCommission = typedPercent(data.commissionPercent);
  const commissionPct = !data.agentReferral ? 0 : explicitCommission != null ? explicitCommission : 0.1;
  return { repeatPct, clientPct, commissionPct };
}

/** Nearest-pound client stack. Finance.gs repeats this arithmetic on its own. */
export function settleClientTotals(input: {
  weottCost: number;
  marginRate: number;
  repeatPct: number;
  clientPct: number;
  commissionPct: number;
}) {
  const weottCost = money(input.weottCost);
  const marginAmount = pound(weottCost * input.marginRate);
  const packagePreVat = pound(weottCost + marginAmount);
  const repeatDiscountAmount = pound(packagePreVat * input.repeatPct);
  const costToClient = packagePreVat - repeatDiscountAmount;
  const clientDiscountAmount = pound(costToClient * input.clientPct);
  const commissionAmount = pound(costToClient * input.commissionPct);
  const updatedProfit = marginAmount - repeatDiscountAmount - clientDiscountAmount - commissionAmount;
  const vat = pound(costToClient * VAT_RATE);
  const grand = costToClient + vat;
  return {
    weottCost,
    marginAmount,
    packagePreVat,
    repeatDiscountAmount,
    costToClient,
    clientDiscountAmount,
    commissionAmount,
    updatedProfit,
    vat,
    grand,
  };
}

export function calcFinancials(data: QuoteFormInput) {
  const breakdown = calcBaseCostBreakdown(data);
  // Total cost to WEOTT = Sections 1–13 + contingency. A typed totalCost overrides that total.
  const autoTotal = breakdown.total;
  const manual = parseFloat(data.totalCost);
  const honorManual = data.baseCostAuto !== true && String(data.totalCost ?? '').trim() !== '';
  const weottRaw = honorManual && Number.isFinite(manual) ? Number(manual) : autoTotal;

  const margin = marginRateFor(data);
  const adjustments = resolveAdjustments(data);
  const settled = settleClientTotals({
    weottCost: weottRaw,
    marginRate: margin,
    repeatPct: adjustments.repeatPct,
    clientPct: adjustments.clientPct,
    commissionPct: adjustments.commissionPct,
  });
  const {
    weottCost,
    marginAmount,
    packagePreVat: costToClientBeforeDiscount,
    repeatDiscountAmount: discountAmount,
    costToClient,
    clientDiscountAmount,
    commissionAmount,
    updatedProfit,
    vat,
    grand,
  } = settled;
  const discountPct = adjustments.repeatPct;
  const clientDiscountPct = adjustments.clientPct;
  const effectiveCommission = adjustments.commissionPct;
  const guests = parseFloat(data.guestCount) || 0;
  const costPerGuestExc = guests > 0 ? money(costToClient / guests) : 0;
  const costPerGuestInc = guests > 0 ? money(grand / guests) : 0;

  return {
    baseCost: weottCost,
    autoBaseCost: money(autoTotal),
    subtotalBeforeContingency: money(breakdown.subtotalBeforeContingency),
    contingency: money(breakdown.contingency),
    contingencyRate: CONTINGENCY_RATE,
    margin,
    marginAmount,
    costToClient,
    costToClientBeforeDiscount,
    discountPercent: discountPct,
    discountAmount,
    clientDiscountPercent: clientDiscountPct,
    clientDiscountAmount,
    commissionPercent: effectiveCommission,
    commissionAmount,
    updatedProfit,
    vat,
    vatRate: VAT_RATE,
    grand,
    upgradeTotal: breakdown.upgradesTotal,
    costPerGuestExc,
    costPerGuestInc,
    sectionTotals: breakdown.sectionTotals,
    lines: breakdown.lines,
    rateParts: breakdown.rateParts,
    hours: breakdown.hours,
    notes: breakdown.notes,
  };
}

function guestToken(raw?: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  const n = parseFloat(text);
  if (!Number.isFinite(n)) return text;
  return Number.isInteger(n) ? String(n) : text;
}

/** "120–150" when the upper count is above the lower one. Saved quotes, review, and PDFs share this. */
export function guestRangeLabel(lowRaw?: string, highRaw?: string): string {
  const low = guestToken(lowRaw);
  const high = guestToken(highRaw);
  const lowN = parseFloat(low);
  const highN = parseFloat(high);
  if (low && high && Number.isFinite(lowN) && Number.isFinite(highN) && highN > lowN) return `${low}\u2013${high}`;
  return low;
}

/** Payload shape expected by Flask POST /generate. Money is UI-only (quoteFinance.ts). */
export function buildStargtmPayload(opts: {
  form: QuoteFormInput;
  financials: ReturnType<typeof calcFinancials>;
  lead?: {
    name?: string;
    email?: string;
    phone?: string;
    company?: string;
    referenceNumber?: string;
    designation?: string;
    preparedBy?: string;
    assignedRep?: string;
    budget?: string;
    vessels?: string;
    market?: string;
    source?: string;
    yearOfEvent?: string;
    repeatClient?: string | boolean;
    eventDateDisplay?: string;
    eventDateFlexibleBool?: boolean;
    requestedEventTimes?: string;
    groupSize?: string;
    groupSizeQuote?: number | string;
    progressNotes?: string;
  } | null;
  nexusLead?: Record<string, unknown> | null;
  templateId?: string;
  category?: 'corporate' | 'wedding';
  selectedInserts?: string[];
  progressNotes?: string;
  packageWording?: PackageWordingColumns | Record<string, string[]>;
  menuLinks?: Record<string, string>;
  staffContact?: {
    name: string;
    title: string;
    phone: string;
    mobile?: string;
    email: string;
  };
  /** Raw lead full event date (e.g. Wednesday 2nd December 2026) for flexible display. */
  fullEventDate?: string;
}) {
  const {
    form,
    financials: fin,
    lead,
    nexusLead,
    templateId,
    category,
    selectedInserts,
    packageWording,
    menuLinks,
    staffContact,
    fullEventDate,
  } = opts;
  const guests = parseFloat(form.guestCount) || 0;
  const lower = (form.eventType || '').toLowerCase();
  const resolvedCategory =
    category ||
    (lower.includes('wedding') || lower.includes('engagement') ? 'wedding' : 'corporate');
  const contact = staffContact || {
    name: 'Katherine Bulaon',
    title: 'Client Relationship Manager',
    phone: '020 8323 5827',
    email: 'sales@westendonthethames.com',
  };
  const contactPhones = staffPhoneSlots(contact.phone, contact.mobile);
  const clientPhones = formatPhoneDisplay(lead?.phone);

  const preparedRaw = String(lead?.preparedBy || lead?.assignedRep || contact.name || '');
  const preparedBy = fullStaffName(preparedRaw.includes('|') ? preparedRaw.split('|')[0].trim() : preparedRaw);
  const quoteDate =
    `${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} | Quotation valid for 28 days`;
  const nexusOut = {
    ...(nexusLead || lead || {}),
    preparedBy,
    assignedRep: lead?.assignedRep || lead?.preparedBy || preparedBy,
    contact_name: contact.name,
    contact_title: contact.title,
    contact_phone: contactPhones.phone,
    contact_mobile: contactPhones.mobile || undefined,
    contact_email: contact.email,
    phone: clientPhones || undefined,
  } as Record<string, unknown>;
  const eventDate = formatEventDateForProposal({
    eventDate: form.eventDate,
    dateFlexible: form.dateFlexible,
    fullEventDate:
      fullEventDate ||
      (typeof nexusLead?.fullEventDate === 'string' ? nexusLead.fullEventDate : undefined),
    eventDateDisplay: lead?.eventDateDisplay,
  });

  const guestsInt = Math.round(guests) || 0;
  const guestRange = guestRangeLabel(
    form.guestCount || (guestsInt ? String(guestsInt) : lead?.groupSize),
    form.guestCountHigh,
  );

  const selectedLineLabels = (fin.lines || []).map((l) => l.label);
  const fromSchedule = timingFieldsFromItinerary(
    String((form as { proposalTimingsNotes?: string }).proposalTimingsNotes || ''),
  );
  const timings = {
    embarkation: fromSchedule?.embarkation || form.embarkation,
    departure: fromSchedule?.departure || form.departure,
    returnTime: fromSchedule?.returnTime || form.returnTime,
    disembarkation: fromSchedule?.disembarkation || form.disembarkation,
  };

  return {
    event_type: form.eventType,
    category: resolvedCategory,
    template_id: templateId || undefined,
    manual_template: Boolean(templateId),
    selectedInserts: selectedInserts || [],
    vessel: form.vesselType[0] || undefined,
    vessels: form.vesselType.join(', ') || lead?.vessels || undefined,
    budget: lead?.budget || undefined,
    nexusLead: nexusOut,
    lead: {
      proposal_ref: formatProposalRef(lead?.referenceNumber, form.quoteVersion),
      reference_number: lead?.referenceNumber || undefined,
      quote_date: quoteDate,
      client_name: lead?.name,
      organisation: lead?.company,
      telephone: clientPhones || undefined,
      email: lead?.email,
      event_type: form.eventType,
      event_date: eventDate,
      date_flexible: Boolean(form.dateFlexible),
      event_timings: formatEventTimingsPayload(timings),
      departure: timings.departure || undefined,
      returnTime: timings.returnTime || undefined,
      disembarkation: timings.disembarkation || undefined,
      embarkation: timings.embarkation || undefined,
      guest_range: guestRange,
      guest_quote_n: String(guestsInt || lead?.groupSizeQuote || ''),
      prepared_by: preparedBy,
      contact_name: contact.name,
      contact_title: contact.title,
      contact_phone: contactPhones.phone,
      contact_mobile: contactPhones.mobile || undefined,
      contact_email: contact.email,
      budget: lead?.budget,
      vessels: form.vesselType.join(', ') || lead?.vessels,
      market: lead?.market,
      source: lead?.source,
      year_of_event: lead?.yearOfEvent,
      repeat_client: form.repeatClient ? 'YES' : 'NO',
      agent: form.agentReferral ? 'YES' : undefined,
      key_items: isQuoteInstructionKeyItems(form.keyItems || '') ? form.keyItems : undefined,
      quote_version: form.quoteVersion || undefined,
      weekly_period: form.weeklyPeriod || fin.rateParts?.weeklyPeriod,
      day_period: form.dayPeriod || fin.rateParts?.dayPeriod,
      group_bracket: form.groupBracket || fin.rateParts?.groupBracket,
      no_of_tables: form.noOfTables || undefined,
    },
    calculations: {
      guests: guestsInt,
      guest_range: guestRange,
      package_cost: fin.costToClient,
      vat: fin.vat,
      grand_total: fin.grand,
    },
    selectedUpgrades: UPGRADES.filter((u) => form.selectedUpgrades.includes(u.label)).map((u) => u.id),
    selectedUpgradeLabels: form.selectedUpgrades,
    selectedLineIds: resolveSelectedLineIds(form),
    selectedLineLabels,
    departure: form.departure,
    returnTime: form.returnTime,
    packageWording: packageWording || {},
    menuLinks: menuLinks || {},
    financials: {
      baseCost: fin.baseCost,
      subtotalBeforeContingency: fin.subtotalBeforeContingency,
      contingency: fin.contingency,
      contingencyRate: fin.contingencyRate,
      margin: fin.margin,
      marginAmount: fin.marginAmount,
      costToClient: fin.costToClient,
      costToClientBeforeDiscount: fin.costToClientBeforeDiscount,
      discountPercent: fin.discountPercent,
      discountAmount: fin.discountAmount,
      clientDiscountPercent: fin.clientDiscountPercent,
      clientDiscountAmount: fin.clientDiscountAmount,
      commissionPercent: fin.commissionPercent,
      commissionAmount: fin.commissionAmount,
      updatedProfit: fin.updatedProfit,
      vat: fin.vat,
      vatRate: fin.vatRate,
      upgradeTotal: fin.upgradeTotal,
      grandTotal: fin.grand,
      costPerGuestExc: fin.costPerGuestExc,
      costPerGuestInc: fin.costPerGuestInc,
      sectionTotals: fin.sectionTotals,
      hours: fin.hours,
      rateParts: fin.rateParts,
    },
    form,
    progressNotes: opts.progressNotes || lead?.progressNotes || '',
  };
}
