/**
 * Feedback notes are emailed by the proposal engine. The SPA never opens a mail client.
 */
import { PROPOSAL_ENGINE_URL } from '@/lib/backendUrls';
import { engineAuthHeaders } from '@/lib/teamSession';

export type FeedbackAbout = 'bug' | 'change';

export type FeedbackLeadTag = {
  kind: 'lead';
  id: string;
  name: string;
  company: string;
  referenceNumber: string;
};

export type FeedbackQuoteTag = {
  kind: 'quote';
  id: string;
  name: string;
  referenceNumber: string;
};

export type FeedbackTag = FeedbackLeadTag | FeedbackQuoteTag;

export type FeedbackMailPayload = {
  about: FeedbackAbout;
  pageLabel: string;
  stepLabel?: string;
  fieldLabel: string;
  exactChange: string;
  words?: string;
  tags: FeedbackTag[];
  sentAt: string;
};

export async function sendFeedback(payload: FeedbackMailPayload): Promise<void> {
  const res = await fetch(`${PROPOSAL_ENGINE_URL}/feedback`, {
    method: 'POST',
    headers: engineAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  let message = 'Feedback could not be sent.';
  try {
    const body = (await res.json()) as { ok?: boolean; error?: string };
    if (res.ok && body?.ok) return;
    if (body?.error) message = body.error;
  } catch {
    /* a proxy can answer with an empty body */
  }
  throw new Error(message);
}
