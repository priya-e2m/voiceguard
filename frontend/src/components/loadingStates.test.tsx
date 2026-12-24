// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ActivityTimeline } from './ActivityTimeline';
import { DraftsTable } from './DraftsTable';
import type { ActivityEvent, Draft } from '../services/api';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const draft: Draft = {
  id: 'draft-1', client_id: 'client-1', title: 'Launch email', content: 'Hello world',
  status: 'draft', current_version: 1, score: null, last_reviewed_at: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  archived_at: null, review_count: 0, word_count: 2, char_count: 11,
};
const event: ActivityEvent = {
  id: 'event-1', client_id: 'client-1', type: 'draft_created', actor: 'Priya',
  summary: 'created a draft', created_at: '2026-01-01T00:00:00Z',
};
const noOp = () => undefined;

it('shows a delayed draft skeleton only for the first fetch', async () => {
  vi.useFakeTimers();
  const { rerender } = render(<DraftsTable drafts={[]} loading onOpen={noOp} onCreate={noOp} onArchive={noOp} onUnarchive={noOp} />);
  expect(screen.queryByRole('status')).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(screen.getByRole('status').textContent).toContain('Loading');
  rerender(<DraftsTable drafts={[draft]} loading hasLoaded onOpen={noOp} onCreate={noOp} onArchive={noOp} onUnarchive={noOp} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(screen.getByText('Launch email')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('Updating drafts');
  expect(document.querySelector('.vg-skeleton')).toBeNull();
});

it('shows draft empty and retryable error states', () => {
  const props = { drafts: [], onOpen: noOp, onCreate: noOp, onArchive: noOp, onUnarchive: noOp };
  const { rerender } = render(<DraftsTable {...props} />);
  expect(screen.getByText('No drafts match this filter')).toBeTruthy();
  const onRetry = vi.fn();
  rerender(<DraftsTable {...props} error="Network unavailable" onRetry={onRetry} />);
  expect(screen.getByRole('alert').textContent).toContain('Network unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(onRetry).toHaveBeenCalledOnce();
});

it('keeps activity content visible during a background refresh', () => {
  render(<ActivityTimeline events={[event]} loading hasLoaded onSelectDraft={noOp} />);
  expect(screen.getByText(/created a draft/)).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('Updating activity');
  expect(document.querySelector('.vg-skeleton')).toBeNull();
});

it('shows activity skeleton, empty state, and retryable error state', async () => {
  vi.useFakeTimers();
  const { rerender } = render(<ActivityTimeline events={[]} loading />);
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  expect(screen.getByRole('status').textContent).toContain('Loading');
  rerender(<ActivityTimeline events={[]} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(screen.getByText('No activity yet')).toBeTruthy();
  const onRetry = vi.fn();
  rerender(<ActivityTimeline events={[]} error="Network unavailable" onRetry={onRetry} />);
  expect(screen.getByRole('alert').textContent).toContain('Network unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(onRetry).toHaveBeenCalledOnce();
});
