import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { expect, it } from 'vitest';
import type { ViewOptions } from '../utils/navigationUtils';
import { useRouteDraftDelivery } from './useRouteDraftDelivery';

const intent: ViewOptions & { workingDir: string } = { draftOnly: true, noAutoSubmit: true, workingDir: 'D:\\project', section: 'kept',
  initialMessage: { msg: '同一示例文本', images: [{ data: 'attachment', mimeType: 'image/png' }] } };
type Captured = { release?: () => void };
function Probe({ captured }: { captured: Captured }) {
  const location = useLocation(), navigate = useNavigate();
  const state = location.state as ViewOptions | null;
  const { delivery, onDelivered } = useRouteDraftDelivery(state?.draftOnly ? state.initialMessage?.msg : undefined);
  return <>
    <output data-testid="path">{location.pathname}{location.search}</output>
    <output data-testid="state">{JSON.stringify(state)}</output>
    <output data-testid="key">{location.key}</output>
    <output data-testid="delivery">{JSON.stringify(delivery)}</output>
    <button onClick={() => delivery && onDelivered(delivery.id)}>Consume</button>
    <button onClick={() => delivery && onDelivered('wrong-route')}>Wrong receipt</button>
    <button onClick={() => { if (delivery) captured.release = () => onDelivered(delivery.id); }}>Hold receipt</button>
    <button onClick={() => captured.release?.()}>Release receipt</button>
    <button onClick={() => navigate('/other?resumeSessionId=B', { state: intent })}>Other target</button>
    <button onClick={() => navigate('/target?resumeSessionId=A', { state: { ...intent, draftTextMode: 'seed-if-empty' } })}>Seed target</button>
    <button onClick={() => navigate(-1)}>Back</button>
  </>;
}
function show(captured: Captured, unmountOnOther = false) {
  function Shell() {
    const location = useLocation();
    return unmountOnOther && location.pathname === '/other'
      ? <><output data-testid="path">{location.pathname}{location.search}</output><output data-testid="state">{JSON.stringify(location.state)}</output><button onClick={() => captured.release?.()}>Release receipt</button></>
      : <Probe captured={captured} />;
  }
  return render(<StrictMode><MemoryRouter initialEntries={['/before', { pathname: '/target', search: '?resumeSessionId=A', state: intent }]} initialIndex={1}><Shell /></MemoryRouter></StrictMode>);
}
it('defaults to append and delivers the explicitly requested creation seed policy', () => {
  show({});
  expect(JSON.parse(screen.getByTestId('delivery').textContent!)).toMatchObject({ mode: 'append' });
  fireEvent.click(screen.getByRole('button', { name: 'Seed target' }));
  expect(JSON.parse(screen.getByTestId('delivery').textContent!)).toMatchObject({ mode: 'seed-if-empty', text: intent.initialMessage!.msg });
  fireEvent.click(screen.getByRole('button', { name: 'Consume' }));
  expect(JSON.parse(screen.getByTestId('state').textContent!).initialMessage.msg).toBe('');
});
it('replaces only the delivered text in the current entry and keeps non-text intent and back navigation intact', async () => {
  show({});
  fireEvent.click(screen.getByRole('button', { name: 'Wrong receipt' }));
  expect(JSON.parse(screen.getByTestId('state').textContent!)).toEqual(intent);
  fireEvent.click(screen.getByRole('button', { name: 'Consume' }));
  await waitFor(() => expect(JSON.parse(screen.getByTestId('state').textContent!)).toEqual({
    ...intent, initialMessage: { ...intent.initialMessage, msg: '' },
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('path')).toHaveTextContent('/before');
});
it('cannot consume or navigate to an old target with a late receipt even when the new text is identical', () => {
  show({});
  fireEvent.click(screen.getByRole('button', { name: 'Hold receipt' }));
  fireEvent.click(screen.getByRole('button', { name: 'Other target' }));
  const key = screen.getByTestId('key').textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Release receipt' }));
  expect(screen.getByTestId('path')).toHaveTextContent('/other?resumeSessionId=B');
  expect(screen.getByTestId('key').textContent).toBe(key);
  expect(JSON.parse(screen.getByTestId('state').textContent!)).toEqual(intent);
});
it('ignores receipts after the receiving component unmounts within the same router', () => {
  show({}, true);
  fireEvent.click(screen.getByRole('button', { name: 'Hold receipt' }));
  fireEvent.click(screen.getByRole('button', { name: 'Other target' }));
  fireEvent.click(screen.getByRole('button', { name: 'Release receipt' }));
  expect(screen.getByTestId('path')).toHaveTextContent('/other?resumeSessionId=B');
  expect(JSON.parse(screen.getByTestId('state').textContent!)).toEqual(intent);
});
