/**
 * Feedback notes go to Ian through the Apps Script web app (MailApp).
 * The script owner is the sender. The SPA never opens a mail client.
 */
import { callAppsScript } from '@/lib/appsScriptClient';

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

type FeedbackMailResult = {
  ok?: boolean;
  failureEvent?: { reason?: string };
};

export async function sendFeedback(payload: FeedbackMailPayload): Promise<void> {
  const result = await callAppsScript<FeedbackMailResult>('FeedbackMail', payload);
  if (!result?.ok) {
    throw new Error(result?.failureEvent?.reason || 'Feedback could not be sent.');
  }
}
