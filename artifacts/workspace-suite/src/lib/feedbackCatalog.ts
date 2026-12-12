/**
 * Pages and fields a Feedback note can point at.
 * Labels match the controls already on each screen.
 */
import { STEPS } from '@/pages/forms/useQuoteWizardState';
import { SECTION_META, linesForSection } from '@/lib/quoteBuilderCatalog';

export const FEEDBACK_PAGES = [
  { id: 'home', label: 'Home' },
  { id: 'leads', label: 'Leads' },
  { id: 'quote-builder', label: 'Quote Builder' },
  { id: 'saved-quotes', label: 'Saved Quotes' },
  { id: 'quote-review', label: 'Quote review' },
  { id: 'proposal-doc', label: 'Proposal Doc' },
  { id: 'settings', label: 'Settings' },
  { id: 'whole-product', label: 'The whole product' },
] as const;

export type FeedbackPageId = (typeof FEEDBACK_PAGES)[number]['id'];

export const QUOTE_BUILDER_STEPS = STEPS;

export type FeedbackField = {
  id: string;
  label: string;
  group?: string;
  /** Sent in the email. Defaults to the visible label. */
  emailLabel?: string;
};

const WHOLE = 'whole';

function field(id: string, label: string, group?: string, emailLabel?: string): FeedbackField {
  return { id, label, group, emailLabel };
}

function wholeField(pageId: FeedbackPageId): FeedbackField {
  if (pageId === 'quote-builder') return field(WHOLE, 'The whole step');
  if (pageId === 'whole-product') return field(WHOLE, 'The whole product');
  return field(WHOLE, 'The whole page');
}

const HOME_FIELDS: FeedbackField[] = [
  field('page-heading', 'PAGE'),
  field('tile-leads', 'Leads'),
  field('tile-quote-builder', 'Quote Builder'),
  field('tile-saved-quotes', 'Saved Quotes'),
  field('tile-proposal-doc', 'Proposal Doc'),
  field('tile-feedback', 'Feedback'),
  field('open', 'Open'),
];

const LEADS_FIELDS: FeedbackField[] = [
  field('search', 'Search leads'),
  field('tab-live', 'Live'),
  field('tab-booked', 'Booked'),
  field('tab-dead', 'Dead'),
  field('tab-blacklisted', 'Blacklisted'),
  field('refresh', 'Refresh from Sheets'),
  field('lead-row', 'Lead row'),
  field('contact', 'Contact'),
  field('company', 'Company'),
  field('build-quote', 'Build a Quote'),
  field('email', 'Email', 'Actions'),
  field('call', 'Call', 'Actions'),
  field('notes', 'Notes', 'Actions'),
  field('meet', 'Meet', 'Actions'),
  field('calendar', 'Calendar', 'Actions'),
  field('linkedin', 'LinkedIn', 'Actions'),
  field('rep', 'REP', 'Lead details'),
  field('date', 'Date', 'Lead details'),
  field('times', 'Times', 'Lead details'),
  field('guests', 'Guests', 'Lead details'),
  field('vessel', 'Vessel', 'Lead details'),
  field('budget', 'Budget', 'Lead details'),
  field('market', 'Market', 'Lead details'),
  field('year', 'Year', 'Lead details'),
  field('best-time', 'Call', 'Lead details', 'Lead details — Call'),
  field('add-note', 'Add a note'),
  field('save-note', 'Save Note'),
  field('tag-research', '#research'),
  field('tag-calls', '#calls'),
  field('tag-financial', '#financial'),
  field('tag-logistics', '#logistics'),
  field('tag-pipeline', '#pipeline'),
  field('tag-history', '#history'),
  field('back-profile', 'Back to profile'),
];

const EVENT_CORE: FeedbackField[] = [
  field('source', 'Source'),
  field('vessel-type', 'Vessel Type'),
  field('event-type', 'Event Type'),
  field('quote-version', 'Quote version'),
  field('weekly-period', 'Weekly period'),
  field('day-period', 'Day period'),
  field('group-bracket', 'Group bracket'),
  field('key-items', 'Key items'),
  field('event-date', 'Date of Event'),
  field('date-window', 'Date window'),
  field('date-flexibility', 'Date Flexibility'),
  field('date-fixed', 'Fixed'),
  field('date-flexible', 'Flexible'),
  field('budget', 'Budget (from Enquiry)'),
  field('prepared-by', 'Prepared by (REP)'),
  field('market', 'Market'),
  field('year-of-event', 'Year of event'),
  field('best-time', 'Best time to call'),
  field('group-size', 'Group size (sheet)'),
];

const GUEST_COUNT: FeedbackField[] = [
  field('guest-count', 'Guests (quote / lower)'),
  field('guest-count-high', 'Guests high (proposal range)'),
  field('tables', 'No. of tables'),
];

const SCHEDULE: FeedbackField[] = [
  field('embarkation', 'Embarkation'),
  field('departure', 'Departure'),
  field('return', 'Return'),
  field('disembarkation', 'Disembarkation'),
];

const FINANCIALS: FeedbackField[] = [
  field('apply-discount', 'Apply Client Discount'),
  field('agent-referral', 'Agent Referral'),
  field('margin', 'Target Margin %'),
  field('discount', 'Client Discount % (If applicable)'),
  field('commission', 'Agent Referral Commission % (If applicable)'),
  field('vessel-hire', 'Vessel Hire'),
  field('row-catering', 'Catering'),
  field('row-equipment', 'Catering equipment / surcharge'),
  field('row-beverages', 'Beverages'),
  field('row-entertainment', 'Entertainment'),
  field('row-decor', 'Decor (hours + tables)'),
  field('row-staffing', 'Staffing'),
  field('row-in-house', 'In-house'),
  field('row-other', 'Other'),
  field('row-financial', 'Financial admin'),
  field('row-bespoke', 'Bespoke'),
  field('row-contingency', 'Contingency'),
  field('total-weott', 'Total Cost to WEOTT'),
  field('base-cost', 'Base Cost (£)'),
  field('updated-profit', 'Updated profit'),
  field('cost-to-client', 'Cost to Client (exc VAT)'),
  field('vat', 'VAT (20%)'),
  field('per-guest', '£ / guest (exc / inc VAT)'),
  field('grand-total', 'Grand total (inc. VAT)'),
  field('package-wording', 'Package wording (optional)'),
];

const COST_APPROVAL: FeedbackField[] = [
  field('cross-check', 'Cost Cross-Check'),
  field('key-items', 'Key items'),
  field('sheet-cross-check', 'Quote Sheet cross-check'),
  field('snapshot', 'Snapshot'),
  field('total-weott', 'Total to WEOTT'),
  field('cost-to-client', 'Cost to client (exc VAT)'),
  field('vat', 'VAT (20%)'),
  field('grand-total', 'Grand total (inc. VAT)'),
  field('cost-lines', 'Cost lines'),
  field('download-cost-sheet', 'Download cost sheet'),
  field('view-details', 'View quote details'),
  field('amend', 'Amend Quote'),
  field('share-approval', 'Share for Approval'),
  field('approve', 'Approve and continue'),
];

const PROPOSAL_PACK: FeedbackField[] = [
  field('proposal-type', 'Proposal Type'),
  field('corporate', 'corporate'),
  field('wedding', 'wedding'),
  field('itinerary', 'Itinerary'),
  field('reset-schedule', 'Reset from schedule'),
  field('template', 'Proposal Template'),
  field('show-templates', 'Show all templates'),
  field('inserts', 'Inserts'),
  field('requires-inserts', 'Does this proposal require inserts?'),
  field('inserts-yes', 'Yes'),
  field('inserts-no', 'No'),
  field('suggested-inserts', 'Suggested inserts — click each to confirm'),
  field('save-quote', 'Save quote'),
];

const SAVED_QUOTES: FeedbackField[] = [
  field('tab-all', 'All Quotes'),
  field('tab-approved', 'Approved Quotes'),
  field('tab-disapproved', 'Disapproved Quotes'),
  field('search', 'Search saved quotes'),
  field('clear-search', 'Clear search'),
  field('quote-card', 'Quote card'),
];

const QUOTE_REVIEW: FeedbackField[] = [
  field('close', 'Close'),
  field('share', 'Share quote'),
  field('gmail', 'Gmail'),
  field('drive', 'Google Drive'),
  field('dropbox', 'Dropbox'),
  field('whatsapp', 'WhatsApp'),
  field('copy-link', 'Copy link'),
  field('edit', 'Edit Quote'),
  field('approve', 'Approve Quote'),
  field('disapprove', 'Disapprove Quote'),
  field('delete', 'Delete quote'),
];

const PROPOSAL_DOC: FeedbackField[] = [
  field('search', 'Search proposals'),
  field('clear-search', 'Clear search'),
  field('download', 'Download'),
  field('print', 'Print'),
  field('all', 'All proposals'),
  field('scroll-up', 'Scroll up'),
  field('scroll-down', 'Scroll down'),
  field('proposal-row', 'Proposal row'),
  field('star', 'Star'),
  field('preview', 'Preview'),
  field('close-preview', 'Close preview'),
  field('share', 'Share proposal'),
  field('full-screen', 'Full Screen'),
  field('copy-link', 'Copy Link'),
  field('gmail', 'Gmail'),
  field('drive', 'Google Drive'),
  field('dropbox', 'Dropbox'),
  field('whatsapp', 'WhatsApp'),
  field('edit', 'Edit'),
  field('delete', 'Delete'),
];

const SETTINGS_FIELDS: FeedbackField[] = [
  field('clear', 'Clear all quotes and proposals'),
  field('vessel-photos', 'Vessel Type'),
  field('event-photos', 'Event Type'),
  field('menu-photos', 'Menu Type'),
];

function withNav(fields: FeedbackField[]): FeedbackField[] {
  return [...fields, field('back', 'Back'), field('next', 'Next')];
}

function costLineFields(): FeedbackField[] {
  const out: FeedbackField[] = [field('key-items', 'Key items')];
  for (const sec of SECTION_META) {
    if (sec.id === 'contingency') continue;
    out.push(field(`section:${sec.id}`, sec.title, sec.title, sec.title));
    if (sec.id === 'bespoke') {
      out.push(field('bespoke-lines', 'Bespoke lines', sec.title, `${sec.title} — Bespoke lines`));
      continue;
    }
    for (const line of linesForSection(sec.id)) {
      const emailLabel = `${sec.title} — ${line.label}`;
      out.push(field(`line:${line.id}`, line.label, sec.title, emailLabel));
    }
  }
  return out;
}

const STEP_FIELDS: Record<number, () => FeedbackField[]> = {
  1: () => withNav(EVENT_CORE),
  2: () => withNav(GUEST_COUNT),
  3: () => withNav(SCHEDULE),
  4: () => withNav(costLineFields()),
  5: () => withNav(FINANCIALS),
  6: () => withNav(COST_APPROVAL),
  7: () => withNav(PROPOSAL_PACK),
};

export function feedbackPageLabel(pageId: string): string {
  return FEEDBACK_PAGES.find((page) => page.id === pageId)?.label || pageId;
}

export function feedbackStepLabel(step: number | null): string {
  return QUOTE_BUILDER_STEPS.find((item) => item.n === step)?.label || '';
}

export function feedbackFieldEmailLabel(item: FeedbackField): string {
  if (item.emailLabel) return item.emailLabel;
  if (item.group) return `${item.group} — ${item.label}`;
  return item.label;
}

/** Field list for a page. Quote Builder also needs the step number. */
export function fieldsFor(pageId: FeedbackPageId, step: number | null): FeedbackField[] {
  const whole = wholeField(pageId);
  if (pageId === 'home') return [whole, ...HOME_FIELDS];
  if (pageId === 'leads') return [whole, ...LEADS_FIELDS];
  if (pageId === 'saved-quotes') return [whole, ...SAVED_QUOTES];
  if (pageId === 'quote-review') return [whole, ...QUOTE_REVIEW];
  if (pageId === 'proposal-doc') return [whole, ...PROPOSAL_DOC];
  if (pageId === 'settings') return [whole, ...SETTINGS_FIELDS];
  if (pageId === 'whole-product') return [whole];
  const build = step != null ? STEP_FIELDS[step] : null;
  return [whole, ...(build ? build() : [])];
}
