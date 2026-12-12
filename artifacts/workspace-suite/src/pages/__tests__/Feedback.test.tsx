import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Router } from 'wouter';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppNav } from '@/components/AppNav';
import { Home } from '@/pages/Home';
import { Feedback } from '@/pages/Feedback';
import { sendFeedback } from '@/lib/feedbackMail';
import { toastError } from '@/lib/notify';

vi.mock('@/lib/feedbackMail', () => ({
  sendFeedback: vi.fn(),
}));

vi.mock('@/lib/notify', () => ({
  toastError: vi.fn(),
}));

vi.mock('@/lib/leadCache', () => ({
  readLeadsFromDb: vi.fn(async () => ({
    leads: [
      { id: 1, name: 'Ada Lovelace', company: 'Analytical', referenceNumber: 'REF-1' },
      { id: 2, name: 'Grace Hopper', company: 'Navy', referenceNumber: 'REF-2' },
    ],
  })),
  subscribeLeadsCache: vi.fn(() => () => {}),
}));

vi.mock('@/lib/savedQuotesStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/savedQuotesStore')>();
  return {
    ...actual,
    hydrateSavedQuotesDb: vi.fn(async () => {}),
    listSavedQuotes: vi.fn(() => [
      { id: 'q1', title: 'Summer V1', referenceNumber: 'REF-1', leadName: 'Ada' },
      { id: 'q2', title: 'Winter V2', referenceNumber: 'REF-9', leadName: 'Grace' },
    ]),
    subscribeSavedQuotes: vi.fn(() => () => {}),
  };
});

function renderAt(node: ReactNode, path = '/home') {
  return render(<Router hook={() => [path, () => {}]}>{node}</Router>);
}

describe('Feedback page', () => {
  beforeEach(() => {
    vi.mocked(sendFeedback).mockReset();
    vi.mocked(toastError).mockReset();
  });

  it('sits after Proposal Doc in the nav and on Home', () => {
    const { unmount } = renderAt(<AppNav />);
    const labels = screen.getAllByRole('link').map((link) => link.textContent?.trim());
    expect(labels.indexOf('Feedback')).toBe(labels.indexOf('Proposal Doc') + 1);
    unmount();

    renderAt(<Home />);
    const tiles = screen.getAllByRole('button').map((button) => button.textContent?.replace(/\s+/g, ' ').trim());
    const proposal = tiles.findIndex((label) => label?.startsWith('Proposal Doc'));
    const feedback = tiles.findIndex((label) => label?.startsWith('Feedback'));
    expect(feedback).toBe(proposal + 1);
  });

  it('asks for the page, field, and exact change, and does not ask for a name', async () => {
    renderAt(<Feedback />, '/feedback');

    expect(screen.getByRole('heading', { name: 'FEEDBACK' })).toBeTruthy();
    expect(screen.queryByText(/Your name/i)).toBeNull();
    expect(screen.queryByText(/So Ian knows who sent this/i)).toBeNull();

    fireEvent.submit(screen.getByTestId('feedback-send').closest('form')!);
    expect(screen.getByText('Choose what this is about.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('feedback-about-bug'));
    expect(screen.getByText(/Example: Vessel type saves as blank/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('feedback-about-change'));
    expect(screen.queryByText(/Example: Vessel type saves as blank/)).toBeNull();
    expect(screen.getByText(/Example: Rename Guest count/)).toBeTruthy();

    fireEvent.focus(screen.getByRole('combobox', { name: /Page/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Quote Builder' }));
    expect(screen.getByRole('combobox', { name: /Quote Builder step/ })).toBeTruthy();

    fireEvent.focus(screen.getByRole('combobox', { name: /Quote Builder step/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Event Core' }));
    fireEvent.focus(screen.getByRole('combobox', { name: /Field/ }));
    expect(screen.getByRole('option', { name: 'Source' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Guests (quote / lower)' })).toBeNull();

    fireEvent.focus(screen.getByRole('combobox', { name: /Quote Builder step/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Guest Count' }));
    fireEvent.focus(screen.getByRole('combobox', { name: /Field/ }));
    expect(screen.getByRole('option', { name: 'Guests (quote / lower)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'The whole step' }));

    const tags = screen.getByRole('combobox', { name: /Tag a lead or a quote/ });
    fireEvent.focus(tags);
    fireEvent.click(screen.getByRole('button', { name: 'Quote' }));
    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Summer V1/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('option', { name: /Summer V1/ }));
    fireEvent.click(screen.getByRole('option', { name: /Winter V2/ }));
    expect(screen.getByRole('button', { name: /Remove Summer V1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Remove Winter V2/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Remove Summer V1/ }));
    expect(screen.queryByRole('button', { name: /Remove Summer V1/ })).toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: /Exact change/ }), {
      target: { value: 'Rename Guest count to Party size.' },
    });

    vi.mocked(sendFeedback).mockRejectedValueOnce(new Error('Could not send feedback'));
    fireEvent.submit(screen.getByTestId('feedback-send').closest('form')!);
    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ key: 'feedback-send', title: 'Could not send feedback' }));
    });
    expect(screen.getByRole('textbox', { name: /Exact change/ })).toHaveProperty('value', 'Rename Guest count to Party size.');
    const failedPayload = vi.mocked(sendFeedback).mock.calls[0][0];
    expect(failedPayload).not.toHaveProperty('name');
    expect(failedPayload.tags).toEqual([
      { kind: 'quote', id: 'q2', name: 'Winter V2', referenceNumber: 'REF-9' },
    ]);

    vi.mocked(sendFeedback).mockResolvedValueOnce(undefined);
    fireEvent.submit(screen.getByTestId('feedback-send').closest('form')!);
    expect(await screen.findByText('Success Sent to Developer.')).toBeTruthy();
    expect(screen.getByText('We value your feedback.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send another' })).toBeTruthy();
    const sentPayload = vi.mocked(sendFeedback).mock.calls[1][0];
    expect(sentPayload).toMatchObject({
      about: 'change',
      pageLabel: 'Quote Builder',
      stepLabel: 'Guest Count',
      fieldLabel: 'The whole step',
      exactChange: 'Rename Guest count to Party size.',
    });
    expect(sentPayload).not.toHaveProperty('name');
  });
});
