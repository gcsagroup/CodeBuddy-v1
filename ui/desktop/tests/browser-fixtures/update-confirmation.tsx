import React from 'react';
import { createRoot } from 'react-dom/client';
import { IntlProvider } from 'react-intl';
import zhCN from '../../src/i18n/messages/zh-CN.json';
import '../../src/styles/main.css';
import { applyThemeTokens } from '../../src/theme/theme-tokens';
import type { UpdateState } from '../../src/update/types';
import { SidebarUpdateAction } from '../../src/components/Layout/SidebarUpdateAction';
import { UpdatePanel } from '../../src/components/settings/app/UpdatePanel';
import UpdateSection from '../../src/components/settings/app/UpdateSection';

applyThemeTokens('light');
type Listener = (event: { event: string; data: UpdateState }) => void;
const listeners = new Set<Listener>();
const ready: UpdateState = { phase: 'ready', channel: 'preview', currentVersion: '1.43.17', version: '1.43.18' };
const idle: UpdateState = { ...ready, phase: 'idle', version: undefined };
let state: UpdateState = window.location.search === '?offline'
  ? { ...idle, checkStatus: 'failed' }
  : window.location.search === '?available' ? idle : ready;
let attempts = 0;
function publish(next: UpdateState) {
  state = next;
  for (const listener of listeners) listener({ event: 'state', data: next });
  return state;
}
Object.assign(window, { electron: {
  getVersion: () => ready.currentVersion,
  getSetting: async () => true,
  getUpdateState: async () => state,
  onUpdaterEvent: (fn: Listener) => { listeners.add(fn); return () => listeners.delete(fn); },
  requestNetworkAccess: async () => true,
  checkForUpdates: async () => publish({ ...ready, phase: 'available' }),
  downloadUpdate: async () => {
    publish({ ...ready, phase: 'downloading', percent: 50 });
    await new Promise(resolve => setTimeout(resolve, 600));
    return publish(ready);
  },
  installUpdate: async () => ++attempts === 1 ? ready : publish({ ...ready, phase: 'installing' }),
} });
function UpdateFixture() {
  const [open, setOpen] = React.useState(false);
  return <>
    <aside><SidebarUpdateAction openUpdate={() => setOpen(true)} /></aside>
    <main className="max-w-2xl mx-auto p-6"><h1>CodeBuddy 更新</h1><UpdateSection /></main>
    <UpdatePanel open={open} onOpenChange={setOpen} />
  </>;
}
createRoot(document.getElementById('root')!).render(
  <IntlProvider locale="zh-CN" messages={Object.fromEntries(Object.entries(zhCN).map(([k, v]) => [k, v.defaultMessage]))}>
    <UpdateFixture />
  </IntlProvider>
);
