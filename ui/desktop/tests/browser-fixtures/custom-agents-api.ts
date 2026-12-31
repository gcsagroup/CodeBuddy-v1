import { AGENT_AVATARS, DEFAULT_AGENT_PRESETS, DEFAULT_AGENT_SKILLS } from '../../../../runtime/agent-presets.mjs';
import { DEFAULT_AGENT_TEAMS } from '../../../../runtime/agent-team-presets.mjs';

import { copyAvatar } from '../../src/components/custom-agents/PresetArtwork';
import type { AgentTeam } from '../../src/components/custom-agents/agentApi';

// Saved copies have new IDs and retain their chosen pictures as PNGs.
async function teamCopies() {
  const originals: AgentTeam[] = structuredClone(DEFAULT_AGENT_TEAMS);
  for (const team of originals) {
    team.avatar = await copyAvatar(team.id, team.avatar);
    for (const slot of [team.main, ...team.members]) {
      if (slot.overrides?.avatar) {
        slot.overrides.avatar = await copyAvatar(slot.profile.id, slot.overrides.avatar, team.id, slot.id);
      }
    }
  }
  return Array.from({ length: 16 }, (_, index) => ({
    ...originals[index % originals.length],
    id: 'custom-' + index,
    name: '项目团队 ' + String(index + 1).padStart(2, '0'),
  }));
}
let copies: ReturnType<typeof teamCopies> | undefined;
let profiles: Record<string, unknown>[] = [];
let selectorCleared = false;
const clearedSelection = {revision:3,profile:null,legacy:false,configuration:{kind:'agent',key:'default',sourceKey:'default',profile:null}};
const selectorTeam={id:'selector-team',revision:1,name:'协作测试团队',avatar:'🤖',tags:[],examples:[],description:'',instructions:'',main:{id:'main',profile:DEFAULT_AGENT_PRESETS[0].profile,duty:'',overrides:{}},members:[]};
let selectorSelection={revision:1,profile:DEFAULT_AGENT_PRESETS[0].profile,legacy:false,configuration:{kind:'team',key:'selector',sourceKey:'team:selector-team:1',team:selectorTeam,collaboration:'workgroup'}};
export async function getAcpControlClient() {
  return { extMethod: async (method: string, input: Record<string, unknown>) => {
    const options = new URLSearchParams(window.location.search);
    if (options.has('from-chat')) {
      if (method.endsWith('/agents/current')) return { selection: selectorSelection };
      if (method.endsWith('/teams/select')) {
        throw Object.assign(new Error('Current conversation is retained'), {
          data: { reason: 'team_task_boundary', canStartNewTask: true },
        });
      }
    }
    if (options.has('selector')) {
      if(method.endsWith('/agents/list')) return {profiles:[DEFAULT_AGENT_PRESETS[0].profile],teams:[selectorTeam]};
      if(method.endsWith('/agents/current')) return {selection:selectorCleared ? clearedSelection : selectorSelection};
      if(method.endsWith('/teams/select')) {
        if(input.collaboration!=='workgroup') throw new Error('Collaboration mode was lost');
        selectorSelection={...selectorSelection,revision:selectorSelection.revision+1};
        return {selection:selectorSelection,pending:false};
      }
      if(method.endsWith('/agents/select')) {
        if(input.id === null) { selectorCleared = true; return {selection:clearedSelection,pending:true}; }
        throw Object.assign(new Error('所选配置将用于新任务。当前对话的成员、消息和验收记录会保留。'),{data:{reason:'team_task_boundary',canStartNewTask:true}});
      }
    }
    if (method.endsWith('/teams/status')) return { state: { members: [{id:'lead',name:'lead',status:'idle'},{id:'qa',name:'qa',displayName:'验收工程师',status:'busy',model:'fixed-test-model'}], messages: [{id:'long',from:'qa',to:'lead',text:'Team message from member-fixture: '+('接口约定与实际验收记录。'.repeat(150))+'https://example.invalid/'+('x'.repeat(800))}], tasks: [
      {id:'review',subject:'辅助审查',status:'completed',reviewActivity:{sources:[{taskId:'source'}]},reviewSettlementCurrent:true,acceptance:null,blockedBy:[]},
      {id:'stale',subject:'旧审查',status:'completed',reviewActivity:{sources:[{taskId:'changed'}]},reviewSettlementCurrent:false,acceptance:null,blockedBy:[]},
      {id:'running',subject:'报告核验',status:'in_progress',reviewActivity:{sources:[{taskId:'report'}]},reviewSettlementCurrent:false,acceptance:null,blockedBy:[]},
      {id:'report',subject:'正式报告',status:'in_progress',submission:{},acceptance:null,blockedBy:[]},
    ]} };
    const teams = options.has('many-teams') && method.endsWith('/list')
      ? await (copies ??= teamCopies())
      : [];
    if (method.endsWith('/teams/list')) return { teams, presets: DEFAULT_AGENT_TEAMS };
    if (method.endsWith('/list')) return { profiles, avatars: AGENT_AVATARS, teams, teamPresets: DEFAULT_AGENT_TEAMS };
    if (method.endsWith('/catalog')) return {
      skills: [{ name: 'research', description: '整理资料与核对引用。', source: 'toolbox', availability: 'enabled' }, { name: 'writing', description: '清晰表达复杂内容。', source: 'toolbox', availability: 'disabled', disabled: true }, ...DEFAULT_AGENT_SKILLS.map(skill => ({ ...skill, roleOnly: true, source: 'bundled-role', availability: 'bundled' }))],
      presets: DEFAULT_AGENT_PRESETS,
      tools: [{ name: 'read', description: '读取工作区文件' }, { name: 'write', description: '写入工作区文件' }],
      mcpServers: [{ name: 'knowledge', description: '检索知识库资料', source: 'toolbox', availability: 'configured' }, { name: 'disabled-server', description: '已停用的服务', source: 'toolbox', availability: 'disabled', disabled: true }],
    };
    if (method.endsWith('/save')) {
      const draft = input.profile as Record<string, unknown>;
      const previous = profiles.find(profile => profile.id === draft.id);
      const profile = { ...draft, id: draft.id ?? crypto.randomUUID(), revision: Number(previous?.revision ?? 0) + 1 };
      profiles = [...profiles.filter(saved => saved.id !== profile.id), profile]; return { profile };
    }
    if (method.endsWith('/create-workspace')) return { sessionId: 'fixture-workspace' };
    if (method.endsWith('/delete')) { profiles = profiles.filter(profile => profile.id !== input.id); return {}; }
    throw new Error('Unexpected fixture request');
  } };
}
