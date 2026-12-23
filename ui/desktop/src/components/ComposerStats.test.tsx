import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { ComposerStats } from './ComposerStats';

it('switches from live measured or estimated output to the completed session speed', () => {
  const stats = { decodeTokens: 32, decodeMs: 1000 };
  const view = (liveSpeed: { rate: number | null; estimated: boolean } | null, lastSampledSpeed?: { rate: number; estimated: boolean }) =>
    <ComposerStats stats={stats} liveSpeed={liveSpeed} lastSampledSpeed={lastSampledSpeed}>{null}</ComposerStats>;
  const { rerender } = render(view({ rate: null, estimated: false }), { wrapper: IntlTestWrapper });
  expect(screen.getByRole('button', { name: 'Average generation speed' })).toHaveTextContent('32.0 tok/s');
  rerender(view({ rate: 25, estimated: false }));
  expect(screen.getByRole('button', { name: 'Current generation speed' })).toHaveTextContent('25.0 tok/s');
  rerender(view({ rate: 15, estimated: true }));
  expect(screen.getByText('15.0 tok/s')).toBeVisible();
  rerender(view({ rate: null, estimated: false }, { rate: 15, estimated: true }));
  expect(screen.getByRole('button', { name: 'Last sampled generation speed' })).toHaveTextContent('15.0 tok/s');
  rerender(view({ rate: 0, estimated: false }, { rate: 15, estimated: true }));
  expect(screen.getByRole('button', { name: 'Current generation speed' })).toHaveTextContent('0.00 tok/s');
  rerender(view(null));
  expect(screen.getByRole('button', { name: 'Average generation speed' })).toHaveTextContent('32.0 tok/s');
});

it.each([
  [66126, 66260, '99.8%'],
  [9999, 10000, '99.99%'],
  [1000, 1000, '100%'],
  [820, 1000, '82%'],
  [0, 1000, '0%'],
  [0, 0, 'Not reported'],
  [undefined, undefined, 'Not reported'],
])('shows whole-session cache reads %s / %s alongside speed and context', (cacheReadTokens, promptTokens, expected) => {
  render(<ComposerStats stats={{ decodeTokens: 440, decodeMs: 2000, cacheReadTokens, promptTokens }}>
    <button>Context 3%</button>
  </ComposerStats>, { wrapper: IntlTestWrapper });
  expect(screen.getByText('220 tok/s')).toBeVisible();
  expect(screen.getByText('Cache hit ' + expected)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Context 3%' })).toBeVisible();
});
