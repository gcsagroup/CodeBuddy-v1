import React from 'react';
import { WorkHistoryWindow } from '../../src/components/WorkHistoryWindow';
import ProgressiveMessageList from '../../src/components/ProgressiveMessageList';
import type { Message } from '../../src/types/message';
import { createAcpSessionNotificationAdapter } from '../../src/acp/sessionNotificationAdapter';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { CustomAgents } from '../../src/components/custom-agents/CustomAgents';
import { WorkgroupStatus } from '../../src/components/custom-agents/WorkgroupStatus';
import { AgentSelector } from '../../src/components/custom-agents/AgentSelector';
import ThinkingContent from '../../src/components/ThinkingContent';
import { ToolCallExpandable } from '../../src/components/ToolCallExpandable';
import { getNextChatAgent } from '../../src/utils/nextChatAgent';
import { CompletionReminderCard } from '../../src/components/CompletionReminderCard';
import { applyThemeTokens } from '../../src/theme/theme-tokens';
import { IntlProvider } from 'react-intl';
import cn from '../../src/i18n/messages/zh-CN.json';
import tw from '../../src/i18n/messages/zh-TW.json';
import en from '../../src/i18n/messages/en.json';
const options = new URLSearchParams(window.location.search);
const locale = options.get('locale') ?? 'zh-CN';
const messages = locale === 'en' ? en : locale === 'zh-TW' ? tw : cn;
const translatedMessages = Object.fromEntries(Object.entries(messages).map(([id, message]) => [id, message.defaultMessage]));
import '../../src/styles/main.css';
import '../../src/components/extension-toast.css';
const theme = options.has('dark') ? 'dark' : 'light';
document.documentElement.classList.add(theme);
document.documentElement.style.colorScheme = theme;
applyThemeTokens(theme);
function Location() {
  const location = useLocation();
  return <output data-testid="location" data-choice={JSON.stringify(getNextChatAgent())}>
    {location.pathname + location.search}
  </output>;
}
function MemberActivityFixture() {
  const [ended, setEnded] = React.useState(false);
  const sessionId = 'member-activity';
  const [created] = React.useState(() => Date.now() / 1000);
  const adapter = createAcpSessionNotificationAdapter([{
    id: 'question', role: 'user', created,
    metadata: { userVisible: true, agentVisible: true },
    content: [{ type: 'text', text: 'Check this change' }],
  }]);
  for (const phase of ended ? ['start', 'end'] : ['start']) {
    adapter.apply({
      sessionId,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { subagentLifecycle: {
          type: 'subagent_lifecycle', schema_version: 1, event_id: 'qa-' + phase,
          session_id: sessionId, child_session_id: 'qa-session', activation_id: 'review',
          label: 'QA', phase, created_at: phase === 'start' ? created : Date.now() / 1000,
        } } },
      },
    });
  }
  return <>
    <button onClick={() => setEnded(true)}>Finish review</button>
    <ProgressiveMessageList
      messages={adapter.getMessages()} chat={{sessionId}} sessionType="code_pro"
      isUserMessage={message => message.role === 'user'} isStreamingMessage
    />
  </>;
}
function HistoryWindowFixture() {
  const [visible,setVisible]=React.useState(true);
  const rows=React.useMemo(()=>Array.from({length:240},(_,i)=><p key={i} style={{height:40}}>Record {i}</p>),[]);
  return <><button onClick={()=>setVisible(value=>!value)}>{visible?'Hide window':'Show window'}</button><div hidden={!visible}><div data-radix-scroll-area-viewport style={{height:400,overflow:'auto'}}><WorkHistoryWindow rows={rows} keepAllMounted={false} /></div></div></>;
}
function HiddenHistoryFixture() {
  const [active,setActive]=React.useState(true);
  const [count,setCount]=React.useState(1375);
  const messages: Message[]=Array.from({length:count},(_,i)=>({id:`history-${i}`,role:'assistant',created:i,metadata:{userVisible:true,agentVisible:true},content:[{type:'text',text:`Message ${i}`}]}));
  return <><button onClick={()=>setActive(value=>!value)}>{active?'Hide history':'Show history'}</button><button onClick={()=>setCount(value=>value+1)}>Append history</button>
    <ProgressiveMessageList active={active} messages={messages} chat={{sessionId:'hidden-browser'}} isUserMessage={()=>false} renderMessage={message=><details key={message.id}><summary>{message.id}</summary><p>Preserved details</p></details>} />
  </>;
}
function SelectionFixture() {
  const [started,setStarted]=React.useState(false);
  const [openRequest, setOpenRequest] = React.useState(0);
  const [live, setLive] = React.useState(true);
  return <div style={{padding:'20px',paddingTop:'20vh'}}>
    <p className="mb-4 text-sm text-text-secondary">组件交互验收：运行状态演示</p>
    <ThinkingContent content="检查原始要求与实际证据。" isExpanded={false} isStreaming={live} />
    <ToolCallExpandable compact groupHeading live={live} label="执行项目验收"><p>查看实际检查结果</p></ToolCallExpandable>
    <button className="my-4 rounded border p-2" onClick={()=>setLive(value=>!value)}>{live?'模拟运行结束':'模拟开始运行'}</button>
    {started ? <output data-testid="new-task-choice">{JSON.stringify(getNextChatAgent())}</output> : <div className="flex items-center gap-2 rounded-2xl border p-4"><button aria-label="添加智能体" onClick={()=>setOpenRequest(value=>value+1)}>＋</button><AgentSelector sessionId="selector-chat" busy={false} openRequest={openRequest} onNewTask={()=>setStarted(true)} /></div>}
  </div>;
}
const initialRoute = options.has('from-chat')
  ? '/custom-agents?sessionId=selector-chat'
  : '/custom-agents';
createRoot(document.getElementById('root')!).render(<IntlProvider locale={locale} messages={translatedMessages}><MemoryRouter initialEntries={[initialRoute]}><div style={{ height: 'calc(100vh - 24px)' }}>{options.has('member-activity') ? <MemberActivityFixture /> : options.has('history-window') ? <HistoryWindowFixture /> : options.has('hidden-history') ? <HiddenHistoryFixture /> : options.has('selector') ? <SelectionFixture /> : options.has('completion') ? <div style={{ width: 'min(360px, 100%)' }}><CompletionReminderCard title="项目工作台" body="浏览器验收失败，仍有未完成工作。" open={() => {}} send={async () => {}} /></div> : options.has('workgroup') ? <WorkgroupStatus sessionId="fixture-review" /> : <CustomAgents />}</div><Location /></MemoryRouter></IntlProvider>);
