import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { useObservedSubagentModels } from '../../workspace-panel/WorkspaceSubagents';
import type { InferenceMetadata } from '../../types/message';
import type { AgentModelScope } from './agentModelScope';
import type { TeamSlot } from './agentApi';
import { positionName, presetName } from './presetDisplay';

export function AgentModelOverview({ sessionId, scope, latestInference }: {
  sessionId: string | null; scope: AgentModelScope; latestInference?: InferenceMetadata | null;
}) {
  const intl = useIntl();
  const tx = (en: string, zh: string, tw = zh) => selectNativeText(intl.locale, en, zh, tw);
  const observed = useObservedSubagentModels(sessionId);
  const current = scope.current, adopted = current?.effectiveConfiguration;
  if (!scope.scoped && !observed?.length && !latestInference) return null;
  const origins = { slot: tx('Team setting', '本队设置', '本隊設定'), role: tx('Role setting', '角色设置', '角色設定'),
    caller: tx('Inherited from the caller', '沿用调用方', '沿用呼叫方'), unknown: tx('Source unavailable', '来源暂不可用', '來源暫不可用') };
  const configuredModel = (slot: TeamSlot) => {
    const override = slot.overrides.inference;
    const model = { ...slot.profile.inference, ...override }.model;
    const origin = Object.prototype.hasOwnProperty.call(override ?? {}, 'model') ? model ? 'slot' : 'caller' : slot.profile.inference?.model ? 'role' : 'caller';
    return model ? <>{model.modelId} · {origins[origin]}</> : origins.caller;
  };
  const identity = adopted?.kind === 'team' || adopted?.kind === 'team-member' ? adopted.team : adopted?.profile;
  const name = adopted?.kind === 'team-member' ? positionName(adopted.team, adopted.slot, intl.locale)
    : identity && presetName(identity, intl.locale);
  const delegated = adopted?.kind === 'team' && !adopted.collaboration ? adopted : undefined;
  const participants = new Set(observed?.filter(child =>
    delegated && child.turnObserved && !child.stale && child.memberSource?.sourceKey === delegated.sourceKey &&
    delegated.team.members.some(slot => slot.id === child.memberSource?.slotId)
  ).map(child => child.id));
  const incomplete = !observed || observed.some(child => child.pending || child.stale ||
    (child.turnObserved && !child.memberSource?.sourceKey));
  const turnLabels = {
    running: tx('Working', '执行中', '執行中'), completed: tx('Turn ended', '本轮已结束', '本輪已結束'),
    failed: tx('Failed', '执行失败', '執行失敗'), interrupted: tx('Interrupted', '已中断', '已中斷'),
    blocked: tx('Blocked', '受阻'), limited: tx('Limit reached', '达到限制', '已達限制'),
  };
  const selectedTeam = scope.team;
  return <details className="mx-1 mb-1 border-b border-border-primary pb-2 text-[11px] leading-5">
    <summary className="cursor-pointer rounded px-1.5 py-1 font-medium focus-visible:outline-2 focus-visible:outline-text-primary">
      {tx('Agent models and sources', '智能体模型与来源', '智慧體模型與來源')}
    </summary>
    <div className="mt-1 max-h-[min(18rem,36vh)] space-y-3 overflow-y-auto overscroll-contain px-1.5 pb-1 [overflow-wrap:anywhere]">
      {scope.scoped && <p className="text-text-primary/80">{tx('Changes here affect the main agent. Members keep their independent model settings.', '这里仅修改主智能体；成员保留各自的独立模型设置。', '這裡僅修改主智慧體；成員保留各自的獨立模型設定。')}</p>}
      {current && <div>
        <p className="font-medium">{tx('Adopted main configuration', '主智能体已采用配置', '主智慧體已採用設定')}{name && ` · ${name}`}</p>
        <p>{adopted?.mainRequest?.model?.modelId ?? tx('No adopted model snapshot is available.', '尚无已采用的模型快照。', '尚無已採用的模型快照。')}</p>
        {current.pending && <p className="text-text-primary/80">{tx('A new selection is waiting for the next input; this adopted configuration belongs to the earlier task.', '新的选择等待后续输入采用；这里显示的仍属于原任务。', '新的選擇等待後續輸入採用；這裡顯示的仍屬於原任務。')}</p>}
      </div>}
      {delegated && <div>
        <p className="font-medium">{tx('Delegation in this conversation', '本对话的委派记录', '本對話的委派紀錄')} · {name} v{delegated.team.revision}</p>
        <p>{tx(`Configured including lead: ${delegated.team.members.length + 1}`,
          `配置 ${delegated.team.members.length + 1} 人（含负责人）`, `設定 ${delegated.team.members.length + 1} 人（含負責人）`)}</p>
        {(!incomplete || participants.size > 0) && <p>{tx(`Members with observed turns, excluding lead: ${participants.size}`,
          `已观察到 ${participants.size} 名成员执行（不含负责人）`, `已觀察到 ${participants.size} 名成員執行（不含負責人）`)}</p>}
        {incomplete && <p>{tx('Participation records are incomplete.', '成员执行记录暂不完整。', '成員執行紀錄暫不完整。')}</p>}
      </div>}
      {selectedTeam && <div>
        <p className="font-medium">{tx('Selected team member settings', '所选团队的成员设置', '所選團隊的成員設定')}</p>
        <ul className="mt-1 space-y-1">{selectedTeam.members.map(slot => <li key={slot.id}>
          <span className="font-medium">{positionName(selectedTeam, slot, intl.locale)}</span><span className="block text-text-primary/80">{configuredModel(slot)}</span>
        </li>)}</ul>
      </div>}
      {!!observed?.length && <div>
        <p className="font-medium">{tx('Native member request configuration', '成员原生请求配置', '成員原生請求設定')}</p>
        <p className="text-text-primary/80">{tx('Recorded before dispatch; this does not confirm a sent or successful request.', '记录于派发前，不代表请求已发出或成功。', '記錄於派發前，不代表請求已送出或成功。')}</p>
        <ul className="mt-1 space-y-2">{observed.map(child => <li key={child.id}>
          <p className="font-medium">{child.memberSource?.memberName ?? child.label}</p>
          {!child.stale && child.turnStatus && <p>{turnLabels[child.turnStatus]}</p>}
          <p title={child.requestModel?.provider}>{child.requestModel?.model ?? tx('No native request configuration read yet.', '尚未读取到原生请求配置。', '尚未讀取到原生請求設定。')}</p>
          {child.memberSource && <p className="text-text-primary/80">{child.memberSource.profileName} · v{child.memberSource.profileRevision} · {origins[child.memberSource.modelSource]}</p>}
          {child.stale && <p className="text-text-primary/80">{tx('Refresh unavailable; last readable configuration shown.', '刷新暂不可用，显示上次可读取的配置。', '重新整理暫不可用，顯示上次可讀取的設定。')}</p>}
        </li>)}</ul>
      </div>}
      {latestInference && <div><p className="font-medium">{tx('Latest message model record', '最近消息的模型记录', '最近訊息的模型記錄')}</p><p>{latestInference.resolvedModel ?? latestInference.requestedModel}</p></div>}
    </div>
  </details>;
}
