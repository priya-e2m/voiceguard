// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TopProgressBar } from './TopProgressBar';
import { beginLoading } from '../lib/loadingBar';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('waits 150 ms before showing and keeps the bar outside layout flow', async () => {
  vi.useFakeTimers();
  render(<TopProgressBar />);
  let finish!: (failed?: boolean) => void;
  act(() => { finish = beginLoading(); });
  const bar = screen.getByRole('progressbar');
  expect(bar.classList.contains('is-visible')).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(149); });
  expect(bar.classList.contains('is-visible')).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(bar.classList.contains('is-visible')).toBe(true);
  expect(bar.style.transform).toMatch(/^scaleX\(/);
  act(() => finish());
  expect(bar.getAttribute('aria-busy')).toBe('false');
  expect(screen.getByRole('status').textContent).toBe('Finished loading');
});

it('tracks overlapping work and completes with an error state', async () => {
  vi.useFakeTimers();
  render(<TopProgressBar />);
  let finishFirst!: (failed?: boolean) => void;
  let finishSecond!: (failed?: boolean) => void;
  act(() => { finishFirst = beginLoading(); finishSecond = beginLoading(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  act(() => finishFirst());
  expect(screen.getByRole('progressbar').getAttribute('aria-busy')).toBe('true');
  act(() => finishSecond(true));
  expect(screen.getByRole('progressbar').classList.contains('is-error')).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('Finished loading');
});

it('shows a slow request toast and completes its visual bar at 30 seconds', async () => {
  vi.useFakeTimers();
  render(<TopProgressBar />);
  let finish!: (failed?: boolean) => void;
  act(() => { finish = beginLoading(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5150); });
  expect(screen.getAllByRole('status').some((node) => node.textContent?.includes('server is waking up'))).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(24_900); });
  expect(screen.getByRole('alert').textContent).toContain('taking longer than expected');
  expect(screen.getByRole('progressbar').getAttribute('aria-busy')).toBe('false');
  await act(async () => { await vi.advanceTimersByTimeAsync(450); });
  expect(screen.getByRole('progressbar').classList.contains('is-visible')).toBe(false);
  act(() => finish());
});
