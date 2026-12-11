import React from 'react';
import { WorkHistoryWindow } from '../../src/components/WorkHistoryWindow';
import ProgressiveMessageList from '../../src/components/ProgressiveMessageList';
import type { Message } from '../../src/types/message';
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
import messages from '../../src/i18n/messages/zh-CN.json';
const translatedMessages = Object.fromEntries(Object.entries(messages).map(([id, message]) => [id, message.defaultMessage]));
import '../../src/styles/main.css';
import '../../src/components/extension-toast.css';
applyThemeTokens(new URLSearchParams(location.search).has('dark') ? 'dark' : 'light');
function Location() { const location = useLocation(); return <output data-testid="location">{location.pathname + location.search}</output>; }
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
createRoot(document.getElementById('root')!).render(<IntlProvider locale="zh-CN" messages={translatedMessages}><MemoryRouter initialEntries={['/custom-agents']}><div style={{ height: 'calc(100vh - 24px)' }}>{new URLSearchParams(location.search).has('history-window') ? <HistoryWindowFixture /> : new URLSearchParams(location.search).has('hidden-history') ? <HiddenHistoryFixture /> : new URLSearchParams(location.search).has('selector') ? <SelectionFixture /> : new URLSearchParams(location.search).has('completion') ? <div style={{ width: 'min(360px, 100%)' }}><CompletionReminderCard title="项目工作台" body="浏览器验收失败，仍有未完成工作。" open={() => {}} send={async () => {}} /></div> : new URLSearchParams(location.search).has('workgroup') ? <WorkgroupStatus sessionId="fixture-review" /> : <CustomAgents />}</div><Location /></MemoryRouter></IntlProvider>);
