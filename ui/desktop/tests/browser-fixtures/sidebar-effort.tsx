import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { IntlProvider } from 'react-intl';
import '../../src/styles/main.css';
import '../../src/styles/desktop-shell.css';
import { CodeProRouteGuard } from '../../src/codepro/CodeProRouteGuard';
import { getWorkspaceModeFromPath } from '../../src/utils/navigationUtils';
import { applyThemeTokens } from '../../src/theme/theme-tokens';
const reportFolder = (method: string, path: string) =>
  (window as typeof window & { fixtureRequest(method: string, input: { path: string }): Promise<unknown> })
    .fixtureRequest(method, { path });
Object.assign(window, { appConfig: { get: (key: string) => key === 'CODEPRO_UNIFIED_MODE' ? false : undefined },
  electron: { platform: 'win32', on: () => {}, off: () => {}, logInfo: () => {}, getConfig: () => ({ GOOSE_DISABLE_NOSTR_SHARING: true }),
    onUpdaterEvent: () => () => {}, getUpdateState: async () => ({ phase: 'idle' }),
    directoryChooser: async () => ({ canceled: false, filePaths: ['D:/Chosen'] }),
    addRecentDir: (path: string) => reportFolder('recent-folder', path),
    openDirectoryInExplorer: async (path: string) => { await reportFolder('open-folder', path); return true; } } });
const dark = new URLSearchParams(window.location.search).has('dark');
document.documentElement.classList.toggle('dark', dark);
applyThemeTokens(dark ? 'dark' : 'light');
const [{ Navigation }, { NavigationProvider, useNavigationContext }, { ModelThinkingMenu }, providers, { loadMessages }] = await Promise.all([
  import('../../src/components/Layout/NavigationPanel'), import('../../src/components/Layout/NavigationContext'),
  import('../../src/components/ThinkingEffortPicker'), import('../../src/acp/providers'), import('../../src/i18n'),
]);
const messages = await loadMessages('zh-CN');
const { readAgentModelScope } = await import('../../src/components/custom-agents/agentModelScope');
const scope = await readAgentModelScope('t-new');
function Route() { const location = useLocation(); return <output data-testid="route">{JSON.stringify({ path: location.pathname, state: location.state })}</output>; }
function Fixture() {
  const location = useLocation();
  const query = new URLSearchParams(window.location.search);
  const { isNavExpanded, setIsNavExpanded } = useNavigationContext();
  const height = query.has('short') ? 'calc(100dvh - 36px)' : query.has('tall') ? 1100 : 700;
  return <div className="desktop-shell bg-background-primary" style={{ display: 'flex', height, overflow: query.has('short') ? 'hidden' : undefined }}>
  <div style={{ width: 260 }}><Navigation workspaceMode={getWorkspaceModeFromPath(location.pathname)} needsTrafficLightInset={query.has('macWindow')} /></div>
  <div style={{ padding: 50 }}>
    {query.has('short') && !isNavExpanded && (
      <button type="button" onClick={() => setIsNavExpanded(true)}>展开导航</button>
    )}
    <Route /><div style={{ marginTop: 200 }}>
    <ModelThinkingMenu provider="fixture" model="model" deferUntilSubmit presentation="slider" agentScope={scope}
      initialSettings={{ thinking: { options: ['low', 'medium', 'high'], value: 'high', toggle: false }, contextWindow: 64000, contextSource: 'catalog' }} />
    <button onClick={() => void providers.applySessionThinkingDraft('t-new', 'fixture', 'model')}>发送测试任务</button>
  </div></div>
</div>; }
const listPage = new URLSearchParams(window.location.search).get('listPage');
const listContent = listPage === 'history'
  ? await import('../../src/components/sessions/SessionListView').then(({default: SessionListView}) => (
      <SessionListView workspaceMode="unified" onSelectSession={() => {}} />
    ))
  : listPage === 'schedule'
    ? await import('../../src/components/schedule/NativeSchedulesView').then(({default: SchedulesView}) => (
        <SchedulesView onClose={() => {}} />
      ))
    : null;
createRoot(document.getElementById('root')!).render(<IntlProvider locale="zh-CN" messages={messages}><MemoryRouter initialEntries={[new URLSearchParams(window.location.search).get('entry') || '/']}><CodeProRouteGuard><NavigationProvider>{listContent ? <div className="h-dvh">{listContent}</div> : <Fixture />}</NavigationProvider></CodeProRouteGuard></MemoryRouter></IntlProvider>);
