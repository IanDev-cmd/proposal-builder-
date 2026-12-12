import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  LayoutGrid,
  ListOrdered,
  MessageSquare,
  PenLine,
  Tag,
  TextCursorInput,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Lead } from '@/components/LeadPanel';
import {
  FEEDBACK_PAGES,
  QUOTE_BUILDER_STEPS,
  feedbackFieldEmailLabel,
  feedbackPageLabel,
  feedbackStepLabel,
  fieldsFor,
  type FeedbackField,
  type FeedbackPageId,
} from '@/lib/feedbackCatalog';
import { readLeadsFromDb, subscribeLeadsCache } from '@/lib/leadCache';
import {
  type FeedbackAbout,
  type FeedbackTag,
  sendFeedback,
} from '@/lib/feedbackMail';
import { toastError } from '@/lib/notify';
import { hydrateSavedQuotesDb, listSavedQuotes, subscribeSavedQuotes, type SavedQuote } from '@/lib/savedQuotesStore';

type Errors = {
  about?: string;
  page?: string;
  step?: string;
  field?: string;
  exact?: string;
};

const EXACT_HELP: Record<FeedbackAbout, string> = {
  bug: 'Name the exact fault. Example: Vessel type saves as blank after I pick a vessel.',
  change: 'Name the exact change. Example: Rename Guest count to Party size.',
};

const WORDS_HELP: Record<FeedbackAbout, string> = {
  bug: 'What were you trying to do, and what happened?',
  change: 'Any extra context Ian should have before making the change.',
};

function isPageId(value: string): value is FeedbackPageId {
  return FEEDBACK_PAGES.some((page) => page.id === value);
}

function joinParts(parts: Array<string | undefined>): string {
  return parts.map((part) => String(part || '').trim()).filter((part) => part && part !== '—').join(' · ');
}

function leadChip(lead: Lead): string {
  return joinParts([lead.name, lead.company, lead.referenceNumber]);
}

function quoteChip(quote: SavedQuote): string {
  return joinParts([quote.title, quote.referenceNumber, quote.leadName]);
}

function tagKey(tag: FeedbackTag): string {
  return `${tag.kind}:${tag.id}`;
}

function tagChip(tag: FeedbackTag): string {
  if (tag.kind === 'lead') return joinParts([tag.name, tag.company, tag.referenceNumber]);
  return joinParts([tag.name, tag.referenceNumber]);
}

function FieldBlock({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const describedBy = [error ? `${id}-error` : '', hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="mb-5">
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-[#101a15]">
        {label}
        {required ? <span className="text-[#FF5A45]"> *</span> : null}
      </label>
      {children(describedBy)}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-[#E22A12]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] leading-relaxed text-[#8fa89a]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function PillIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-black/35" aria-hidden />;
}

function SingleCombobox({
  id,
  icon,
  options,
  value,
  onChange,
  placeholder,
  describedBy,
  invalid,
  inputRef,
}: {
  id: string;
  icon: LucideIcon;
  options: FeedbackField[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const listId = `${id}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.id === value) || null;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) => {
      const hay = `${option.label} ${option.group || ''} ${option.emailLabel || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  const choose = (option: FeedbackField) => {
    onChange(option.id);
    setQuery('');
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActive((index) => Math.min(visible.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = visible[active];
      if (option) choose(option);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  let lastGroup = '';
  const activeId = visible[active] ? `${id}-opt-${visible[active].id}` : undefined;

  return (
    <div ref={rootRef} className="relative">
      <PillIcon icon={icon} />
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? activeId : undefined}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder={placeholder}
        value={open ? query : selected ? feedbackFieldEmailLabel(selected) : ''}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setQuery('');
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`h-[52px] w-full rounded-full bg-[#f3f4f6] pl-11 pr-11 text-[14px] text-[#101a15] outline-none placeholder:text-black/35 focus:ring-2 focus:ring-[#FF5A45]/40 ${
          invalid ? 'ring-2 ring-[#E22A12]/50' : ''
        }`}
      />
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-black/35" aria-hidden />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="scrollbar-thin absolute z-20 mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-black/6 bg-white py-1 shadow-[0_16px_40px_-20px_rgba(16,26,21,0.45)]"
        >
          {visible.length === 0 ? (
            <li className="px-4 py-3 text-[13px] text-[#8fa89a]">Nothing matches.</li>
          ) : (
            visible.map((option, index) => {
              const showGroup = Boolean(option.group && option.group !== lastGroup);
              if (option.group) lastGroup = option.group;
              const isActive = index === active;
              return (
                <li key={option.id} role="presentation">
                  {showGroup ? (
                    <div className="px-4 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8fa89a]">
                      {option.group}
                    </div>
                  ) : null}
                  <div
                    id={`${id}-opt-${option.id}`}
                    role="option"
                    aria-selected={option.id === value}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(option)}
                    className={`cursor-pointer px-4 py-2.5 text-[13px] text-[#101a15] ${
                      isActive ? 'bg-[#FFF1F0]' : ''
                    }`}
                  >
                    {option.label}
                  </div>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}

function TagCombobox({
  id,
  tags,
  onChange,
  leads,
  quotes,
  describedBy,
  invalid,
  inputRef,
}: {
  id: string;
  tags: FeedbackTag[];
  onChange: (tags: FeedbackTag[]) => void;
  leads: Lead[];
  quotes: SavedQuote[];
  describedBy?: string;
  invalid?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const listId = `${id}-listbox`;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'lead' | 'quote'>('lead');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const chosen = new Set(tags.map(tagKey));
    if (kind === 'lead') {
      return leads
        .map((lead) => ({
          key: `lead:${lead.id}`,
          chip: leadChip(lead),
          tag: {
            kind: 'lead' as const,
            id: String(lead.id),
            name: lead.name || '',
            company: lead.company || '',
            referenceNumber: lead.referenceNumber || '',
          },
        }))
        .filter((option) => option.chip && !chosen.has(option.key) && option.chip.toLowerCase().includes(q))
        .slice(0, 40);
    }
    return quotes
      .map((quote) => ({
        key: `quote:${quote.id}`,
        chip: quoteChip(quote),
        tag: {
          kind: 'quote' as const,
          id: quote.id,
          name: quote.title || '',
          referenceNumber: quote.referenceNumber || '',
        },
      }))
      .filter((option) => option.chip && !chosen.has(option.key) && option.chip.toLowerCase().includes(q))
      .slice(0, 40);
  }, [kind, leads, quotes, query, tags]);

  useEffect(() => {
    setActive(0);
  }, [query, kind, open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  const add = (tag: FeedbackTag) => {
    if (tags.some((item) => tagKey(item) === tagKey(tag))) return;
    onChange([...tags, tag]);
    setQuery('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[active];
      if (option) add(option.tag);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Backspace' && !query && tags.length) {
      event.preventDefault();
      onChange(tags.slice(0, -1));
    }
  };

  const emptyLabel =
    kind === 'lead'
      ? leads.length
        ? 'Nothing matches.'
        : 'No leads in this browser yet.'
      : quotes.length
        ? 'Nothing matches.'
        : 'No saved quotes in this browser yet.';
  const activeId = options[active] ? `${id}-opt-${options[active].key}` : undefined;

  return (
    <div ref={rootRef} className="relative">
      <div
        className={`flex min-h-[52px] flex-wrap items-center gap-1.5 rounded-[26px] bg-[#f3f4f6] py-2 pl-11 pr-4 focus-within:ring-2 focus-within:ring-[#FF5A45]/40 ${
          invalid ? 'ring-2 ring-[#E22A12]/50' : ''
        }`}
      >
        <Tag className="pointer-events-none absolute left-4 top-4 h-4 w-4 text-black/35" aria-hidden />
        {tags.map((tag) => {
          const text = tagChip(tag);
          return (
            <span
              key={tagKey(tag)}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#FF5A45] py-1 pl-2.5 pr-1 text-[12px] font-medium text-white"
            >
              <span className="truncate">{text}</span>
              <button
                type="button"
                aria-label={`Remove ${text}`}
                onClick={() => onChange(tags.filter((item) => tagKey(item) !== tagKey(tag)))}
                className="flex h-4 w-4 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white"
              >
                ×
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? activeId : undefined}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          placeholder={tags.length ? 'Add another' : 'Search a lead or a quote'}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-8 min-w-[8rem] flex-1 bg-transparent text-[14px] text-[#101a15] outline-none placeholder:text-black/35"
        />
      </div>
      {open ? (
        <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-black/6 bg-white shadow-[0_16px_40px_-20px_rgba(16,26,21,0.45)]">
          <div className="flex gap-1 border-b border-black/6 p-2">
            {(['lead', 'quote'] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setKind(choice)}
                className={`flex-1 rounded-full px-3 py-1.5 text-[12px] font-semibold ${
                  kind === choice ? 'bg-[#FF5A45] text-white' : 'bg-[#f3f4f6] text-[#101a15]'
                }`}
              >
                {choice === 'lead' ? 'Lead' : 'Quote'}
              </button>
            ))}
          </div>
          <ul id={listId} role="listbox" className="scrollbar-thin max-h-60 overflow-y-auto py-1">
            {options.length === 0 ? (
              <li className="px-4 py-3 text-[13px] text-[#8fa89a]">{emptyLabel}</li>
            ) : (
              options.map((option, index) => (
                <li
                  key={option.key}
                  id={`${id}-opt-${option.key}`}
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => add(option.tag)}
                  className={`cursor-pointer px-4 py-2.5 text-[13px] text-[#101a15] ${
                    index === active ? 'bg-[#FFF1F0]' : ''
                  }`}
                >
                  {option.chip}
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const emptyForm = () => ({
  about: '' as '' | FeedbackAbout,
  pageId: '',
  step: null as number | null,
  fieldId: '',
  exact: '',
  words: '',
  tags: [] as FeedbackTag[],
});

export function Feedback() {
  const formId = useId();
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [quotes, setQuotes] = useState<SavedQuote[]>([]);

  const aboutRef = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLInputElement>(null);
  const stepRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const exactRef = useRef<HTMLInputElement>(null);

  const pageId = isPageId(form.pageId) ? form.pageId : null;
  const showStep = pageId === 'quote-builder';
  const showField = Boolean(pageId) && (!showStep || form.step != null);
  const fieldOptions = useMemo(
    () => (pageId && showField ? fieldsFor(pageId, form.step) : []),
    [pageId, form.step, showField],
  );
  const stepOptions = useMemo(
    () => QUOTE_BUILDER_STEPS.map((step) => ({ id: String(step.n), label: step.label })),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const loadLeads = () => {
      void readLeadsFromDb().then((payload) => {
        if (!cancelled && payload?.leads) setLeads(payload.leads);
      });
    };
    loadLeads();
    const unsubLeads = subscribeLeadsCache(loadLeads);
    void hydrateSavedQuotesDb().then(() => {
      if (!cancelled) setQuotes(listSavedQuotes());
    });
    const unsubQuotes = subscribeSavedQuotes(() => setQuotes(listSavedQuotes()));
    return () => {
      cancelled = true;
      unsubLeads();
      unsubQuotes();
    };
  }, []);

  const setPage = (nextPage: string) => {
    setForm((current) => ({ ...current, pageId: nextPage, step: null, fieldId: '' }));
    setErrors((current) => ({ ...current, page: undefined, step: undefined, field: undefined }));
  };

  const setStep = (nextStep: string) => {
    const step = Number(nextStep);
    setForm((current) => ({ ...current, step: Number.isFinite(step) ? step : null, fieldId: '' }));
    setErrors((current) => ({ ...current, step: undefined, field: undefined }));
  };

  const submit = async () => {
    if (sending) return;
    const nextErrors: Errors = {};
    if (form.about !== 'bug' && form.about !== 'change') nextErrors.about = 'Choose what this is about.';
    if (!pageId) nextErrors.page = 'Choose a page.';
    if (showStep && form.step == null) nextErrors.step = 'Choose the Quote Builder step.';
    const field = fieldOptions.find((option) => option.id === form.fieldId);
    if (showField && !field) nextErrors.field = 'Choose a field.';
    if (!form.exact.trim()) nextErrors.exact = 'Name the exact change.';
    setErrors(nextErrors);
    if (nextErrors.about) {
      aboutRef.current?.focus();
      return;
    }
    if (nextErrors.page) {
      pageRef.current?.focus();
      return;
    }
    if (nextErrors.step) {
      stepRef.current?.focus();
      return;
    }
    if (nextErrors.field) {
      fieldRef.current?.focus();
      return;
    }
    if (nextErrors.exact || !field || !pageId || (form.about !== 'bug' && form.about !== 'change')) {
      exactRef.current?.focus();
      return;
    }

    setSending(true);
    try {
      await sendFeedback({
        about: form.about,
        pageLabel: feedbackPageLabel(pageId),
        stepLabel: showStep ? feedbackStepLabel(form.step) : undefined,
        fieldLabel: feedbackFieldEmailLabel(field),
        exactChange: form.exact.trim().slice(0, 500),
        words: form.words.trim().slice(0, 4000) || undefined,
        tags: form.tags,
        sentAt: new Date().toISOString(),
      });
      setSent(true);
    } catch (err) {
      toastError({ key: 'feedback-send', title: 'Could not send feedback', err });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#f6f7f9] px-4 py-12" data-testid="feedback-page">
      <div className="mx-auto flex w-full max-w-[640px] flex-col items-center">
        <h1 className="text-center text-[48px] font-black leading-none tracking-tight text-[#101a15]">FEEDBACK</h1>

        <div className="mt-8 w-full max-w-[440px] rounded-[28px] border border-black/[0.06] bg-white px-7 py-7 shadow-[0_24px_60px_-28px_rgba(16,26,21,0.45)]">
          {sent ? (
            <div className="flex flex-col items-center py-8 text-center" aria-live="polite">
              <svg viewBox="0 0 120 120" className="h-28 w-28" aria-hidden="true">
                <circle cx="60" cy="60" r="52" fill="none" stroke="#22C55E" strokeWidth="6" strokeLinecap="round" strokeDasharray="327" strokeDashoffset="327">
                  <animate attributeName="stroke-dashoffset" from="327" to="0" dur="0.55s" fill="freeze" />
                </circle>
                <path d="M36 62 L54 80 L86 44" fill="none" stroke="#22C55E" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="90" strokeDashoffset="90">
                  <animate attributeName="stroke-dashoffset" from="90" to="0" dur="0.35s" begin="0.4s" fill="freeze" />
                </path>
              </svg>
              <p className="mt-5 text-[22px] font-bold text-[#101a15]">Success Sent to Developer.</p>
              <p className="mt-2 text-[15px] text-[#5c675f]">We value your feedback.</p>
              <button
                type="button"
                onClick={() => {
                  setForm(emptyForm());
                  setErrors({});
                  setSent(false);
                }}
                className="mt-7 rounded-full bg-[#FF5A45] px-6 py-2.5 text-[14px] font-bold text-white transition-colors hover:bg-[#E22A12]"
              >
                Send another
              </button>
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <div className="mb-5">
                <p id={`${formId}-about`} className="mb-1.5 text-[13px] font-semibold text-[#101a15]">
                  This is about
                  <span className="text-[#FF5A45]"> *</span>
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby={`${formId}-about`}
                  aria-invalid={errors.about ? true : undefined}
                  aria-describedby={errors.about ? `${formId}-about-error` : undefined}
                  className="flex flex-col gap-2"
                >
                  {(
                    [
                      ['bug', 'Nexus did not work as expected'],
                      ['change', 'A change should be made'],
                    ] as const
                  ).map(([value, label], index) => {
                    const selected = form.about === value;
                    return (
                      <button
                        key={value}
                        ref={index === 0 ? aboutRef : undefined}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`feedback-about-${value}`}
                        onClick={() => {
                          setForm((current) => ({ ...current, about: value }));
                          setErrors((current) => ({ ...current, about: undefined }));
                        }}
                        className={`flex h-[52px] items-center justify-center gap-2.5 rounded-full px-4 text-[13px] font-semibold transition-colors ${
                          selected ? 'bg-[#FF5A45] text-white' : 'bg-[#f3f4f6] text-[#101a15] hover:bg-[#eceef1]'
                        }`}
                      >
                        <span
                          aria-hidden
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                            selected ? 'border-white bg-white text-[#FF5A45]' : 'border-black/30 bg-white'
                          }`}
                        >
                          {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                        </span>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {errors.about ? (
                  <p id={`${formId}-about-error`} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-[#E22A12]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {errors.about}
                  </p>
                ) : null}
              </div>

              <FieldBlock id={`${formId}-page`} label="Page" required error={errors.page}>
                {(describedBy) => (
                  <SingleCombobox
                    id={`${formId}-page`}
                    icon={LayoutGrid}
                    options={FEEDBACK_PAGES.map((page) => ({ id: page.id, label: page.label }))}
                    value={form.pageId}
                    onChange={setPage}
                    placeholder="Choose a page"
                    describedBy={describedBy}
                    invalid={Boolean(errors.page)}
                    inputRef={pageRef}
                  />
                )}
              </FieldBlock>

              {showStep ? (
                <FieldBlock id={`${formId}-step`} label="Quote Builder step" required error={errors.step}>
                  {(describedBy) => (
                    <SingleCombobox
                      id={`${formId}-step`}
                      icon={ListOrdered}
                      options={stepOptions}
                      value={form.step == null ? '' : String(form.step)}
                      onChange={setStep}
                      placeholder="Choose a step"
                      describedBy={describedBy}
                      invalid={Boolean(errors.step)}
                      inputRef={stepRef}
                    />
                  )}
                </FieldBlock>
              ) : null}

              {showField ? (
                <FieldBlock id={`${formId}-field`} label="Field" required error={errors.field}>
                  {(describedBy) => (
                    <SingleCombobox
                      id={`${formId}-field`}
                      icon={TextCursorInput}
                      options={fieldOptions}
                      value={form.fieldId}
                      onChange={(fieldId) => {
                        setForm((current) => ({ ...current, fieldId }));
                        setErrors((current) => ({ ...current, field: undefined }));
                      }}
                      placeholder="Choose a field"
                      describedBy={describedBy}
                      invalid={Boolean(errors.field)}
                      inputRef={fieldRef}
                    />
                  )}
                </FieldBlock>
              ) : null}

              <FieldBlock
                id={`${formId}-exact`}
                label="Exact change"
                required
                error={errors.exact}
                hint={
                  form.about === 'bug' || form.about === 'change'
                    ? EXACT_HELP[form.about]
                    : 'Choose what this is about, then name the exact fault or the exact change.'
                }
              >
                {(describedBy) => (
                  <div className="relative">
                    <PillIcon icon={PenLine} />
                    <input
                      ref={exactRef}
                      id={`${formId}-exact`}
                      value={form.exact}
                      maxLength={500}
                      aria-invalid={errors.exact ? true : undefined}
                      aria-describedby={describedBy}
                      placeholder="One sentence"
                      onChange={(event) => {
                        setForm((current) => ({ ...current, exact: event.target.value }));
                        setErrors((current) => ({ ...current, exact: undefined }));
                      }}
                      className={`h-[52px] w-full rounded-full bg-[#f3f4f6] pl-11 pr-4 text-[14px] text-[#101a15] outline-none placeholder:text-black/35 focus:ring-2 focus:ring-[#FF5A45]/40 ${
                        errors.exact ? 'ring-2 ring-[#E22A12]/50' : ''
                      }`}
                    />
                  </div>
                )}
              </FieldBlock>

              <FieldBlock
                id={`${formId}-words`}
                label="In your own words"
                hint={
                  form.about === 'bug' || form.about === 'change'
                    ? WORDS_HELP[form.about]
                    : 'Optional.'
                }
              >
                {(describedBy) => (
                  <div className="relative">
                    <MessageSquare className="pointer-events-none absolute left-4 top-4 h-4 w-4 text-black/35" aria-hidden />
                    <textarea
                      id={`${formId}-words`}
                      value={form.words}
                      maxLength={4000}
                      rows={4}
                      aria-describedby={describedBy}
                      placeholder="Optional"
                      onChange={(event) => setForm((current) => ({ ...current, words: event.target.value }))}
                      className="min-h-[120px] w-full resize-y rounded-3xl bg-[#f3f4f6] py-3.5 pl-11 pr-4 text-[14px] leading-relaxed text-[#101a15] outline-none placeholder:text-black/35 focus:ring-2 focus:ring-[#FF5A45]/40"
                    />
                  </div>
                )}
              </FieldBlock>

              <FieldBlock
                id={`${formId}-tags`}
                label="Tag a lead or a quote"
                hint="Optional. Search leads or saved quotes already on this browser."
              >
                {(describedBy) => (
                  <TagCombobox
                    id={`${formId}-tags`}
                    tags={form.tags}
                    onChange={(tags) => setForm((current) => ({ ...current, tags }))}
                    leads={leads}
                    quotes={quotes}
                    describedBy={describedBy}
                  />
                )}
              </FieldBlock>

              <button
                type="submit"
                disabled={sending}
                data-testid="feedback-send"
                className="mt-1 h-[52px] w-full rounded-full bg-[#FF5A45] text-[15px] font-semibold text-white transition-colors hover:bg-[#E22A12] disabled:opacity-70"
              >
                {sending ? 'Sending…' : 'Send feedback'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default Feedback;
