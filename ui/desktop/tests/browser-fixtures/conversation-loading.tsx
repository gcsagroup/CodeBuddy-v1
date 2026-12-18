import { Suspense, lazy, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { IntlProvider } from 'react-intl';
import SuspenseLoader from '../../src/suspense-loader';
import { revealHistoryTurns } from '../../src/components/revealHistoryTurns';
import ConversationLoading from '../../src/components/ConversationLoading';
import { applyThemeTokens } from '../../src/theme/theme-tokens';
import '../../src/styles/main.css';
import '../../src/styles/startup-loader.css';

const dark = new URLSearchParams(location.search).has('dark');
document.documentElement.classList.toggle('dark', dark);
applyThemeTokens(dark ? 'dark' : 'light');
const PendingApp = lazy(() => new Promise<{ default: () => null }>(() => {}));
function Transcript({ loading }: { loading: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const params = new URLSearchParams(location.search);
  const refreshing = params.has('refresh');
  const fast = params.has('fast');
  useLayoutEffect(() => {
    if (!loading && !refreshing && viewport.current)
      return revealHistoryTurns(viewport.current, fast ? 50 : 350);
  }, [loading, refreshing, fast]);
  return <div ref={viewport} className="h-full">
    {(!loading || refreshing) && [1, 2, 3].map(id =>
      <section key={id} data-chat-turn-id={id}>历史内容已显示 {id}</section>
    )}
    {loading && <ConversationLoading refreshing={refreshing} />}
  </div>;
}

function Fixture() {
  const [loading, setLoading] = useState(true);
  // Match renderer.tsx before App supplies its full-height desktop shell.
  if (new URLSearchParams(location.search).has('root-startup')) {
    const action = new URLSearchParams(location.search).has('slow') ? (
      <><span>启动时间比平时长</span><button type="button" onClick={() => setLoading(false)}>打开模型设置</button></>
    ) : undefined;
    if (!loading) return <main>模型设置</main>;
    return <IntlProvider locale="zh-CN" messages={{ 'suspenseLoader.loading': '正在加载…' }}>
      <Suspense fallback={<SuspenseLoader action={action} />}><PendingApp /></Suspense>
    </IntlProvider>;
  }
  return <IntlProvider locale="zh-CN" messages={{ 'loadingGoose.loadingConversation': '正在加载对话…' }}>
    <div className="flex h-screen flex-col bg-background-primary text-text-primary">
      <header className="p-4">历史对话</header>
      <main className="codepro-conversation relative min-h-0 flex-1" data-testid="conversation-area">
        {new URLSearchParams(location.search).has('startup')
          ? (loading ? <SuspenseLoader label="正在启动…" /> : <p>历史内容已显示</p>)
          : <Transcript loading={loading} />}
      </main>
      <footer className="p-6"><button onClick={() => setLoading(value => !value)}>切换加载状态</button></footer>
    </div>
  </IntlProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
