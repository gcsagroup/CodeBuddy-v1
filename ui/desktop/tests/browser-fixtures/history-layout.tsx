import React from 'react';
import { createRoot } from 'react-dom/client';
import { IntlProvider } from 'react-intl';
import zhCN from '../../src/i18n/messages/zh-CN.json';
import { ModelInventoryNotice } from '../../src/components/ModelInventoryNotice';
import '../../src/styles/main.css';
import { applyThemeTokens } from '../../src/theme/theme-tokens';
applyThemeTokens('light');
document.documentElement.classList.add('light');
Object.assign(window, {
  appConfig: { get: () => undefined },
  electron: { platform: 'win32', getConfig: () => ({}), logInfo: () => {} },
});
import('../../src/components/sessions/SessionListView').then(({ default: History }) => {
  createRoot(document.getElementById('root')!).render(
    <IntlProvider locale="zh-CN" messages={Object.fromEntries(Object.entries(zhCN).map(([k,v]) => [k,v.defaultMessage]))}>
      <div className="desktop-shell flex h-screen" data-platform={new URLSearchParams(location.search).get('platform') ?? 'win32'}>
        <div className="titlebar-drag-region" />
        <div className="isolate flex flex-1 min-w-0">
        <aside className="relative w-[200px] shrink-0 bg-background-secondary">
          <div className="absolute right-[56px] top-2"><ModelInventoryNotice notices={[{providerId:'fixture',providerName:'Fixture',failed:true,changes:[]}]} refresh={async()=>{}} /></div>
          <button className="absolute right-3 top-2" aria-label="Search conversations">搜索</button>
        </aside>
        <div className="min-w-0 flex-1"><History workspaceMode="unified" onSelectSession={() => {}} /></div>
        </div>
      </div>
    </IntlProvider>
  );
});
