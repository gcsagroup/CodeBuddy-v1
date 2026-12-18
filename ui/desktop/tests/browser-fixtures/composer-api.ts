import { fixtureModel, fixtureProvider } from './composer-model-context';
import { DEFAULT_AGENT_TEAMS } from '../../../../runtime/agent-team-presets.mjs';

const profile = {
  id: 'layout-role',
  revision: 1,
  name: '后端开发与接口验收专家超长名称',
  avatar: '🐱',
  prompt: '隔离布局夹具',
  skills: [],
  tools: [],
  mcpServers: [],
  capabilities: 'inherit',
};
let selected: typeof profile | null = profile;
const team = DEFAULT_AGENT_TEAMS.find(item => item.name === '界面优化团队');
const selection = () => {
  const mode = new URLSearchParams(location.search).get('team');
  if (!selected || !mode) return { revision: 1, profile: selected, legacy: false };
  return { revision: 1, profile: team.main.profile, legacy: false, configuration: {
    kind: 'team', team, key: 'fixture-team', sourceKey: 'fixture-team',
    ...(mode === 'workgroup' ? { collaboration: 'workgroup' } : {}),
  } };
};
const modelInfo = { provider: fixtureProvider, model: fixtureModel, contextLimit: 1000000 };
const client = {
  goose: {
    configReadAll_unstable: async () => ({ config: {}, blockedMutationKeys: [] }),
    slashCommandsList_unstable: async () => {
      if (!(window as unknown as { delayCommandInventory?: boolean }).delayCommandInventory) return { availableCommands: [] };
      return new Promise(resolve => Object.assign(window, { releaseCommandInventory: () => resolve({ availableCommands: Array.from({ length: 40 }, (_, i) => ({ name: `late-skill-${i}`, description: '异步加载的技能说明', _meta: { commandType: 'Skill' } })) }) }));
    },
    providersCanonicalModelInfo_unstable: async () => ({ modelInfo }),
    providersConfigRead_unstable: async () => ({
      fields: [
        {
          key: `thinkingEffort:${fixtureModel}`,
          value: JSON.stringify({
            options: ['low', 'medium', 'high'],
            value: 'high',
            toggle: false,
          }),
        },
      ],
    }),
    providersList_unstable: async () => {
      const bridge = window as unknown as { fixtureModelInventory?: () => Promise<unknown> };
      return bridge.fixtureModelInventory ? bridge.fixtureModelInventory() : { entries: [] };
    },
    providersInventoryRefresh_unstable: async (request: { providerIds: string[] }) => {
      const bridge = window as unknown as { fixtureRefreshModels: (request: { providerIds: string[] }) => Promise<unknown> };
      const reply = await bridge.fixtureRefreshModels(request);
      if (reply && typeof reply === 'object' && 'error' in reply) throw reply.error;
      return reply;
    },
    preferencesRead_unstable: async () => ({ revision: 0, values: [] }),
    dictationConfig_unstable: async () => ({ providers: {} }),
    sessionExtensionsList_unstable: async () => ({ extensions: [] }),
  },
  extMethod: async (method: string, input: Record<string, unknown>) => {
    if (method === '_codebuddy/session/input-queue' && 'fixtureQueue' in window)
      return (window as Window & { fixtureQueue(input: Record<string, unknown>): Promise<unknown> }).fixtureQueue(input);
    if (method === '_codebuddy/session/input-queue' && input.action === 'get')
      return { version: 1, revision: 0, paused: false, activeRunId: null, items: [], selection: null };
    if (method === '_goose/unstable/model-settings/read') {
      if (input.providerId !== fixtureProvider || input.modelId !== fixtureModel)
        throw new Error('Unexpected composer fixture model');
      return {
        providerId: fixtureProvider,
        modelId: fixtureModel,
        contextWindow: modelInfo.contextLimit,
        contextSource: 'models',
        thinking: { options: ['low', 'medium', 'high'], value: 'high', toggle: false },
      };
    }
    if (method === '_codebuddy/main-conversation/overview')
      return (window as unknown as { fixtureProjectBrief(input: Record<string, unknown>): Promise<unknown> }).fixtureProjectBrief(input);
    if (method === '_codebuddy/agents/list') return { profiles: [profile], presets: [], teamPresets: DEFAULT_AGENT_TEAMS };
    if (method === '_codebuddy/teams/status') return { state: { members: [], tasks: [], messages: [] } };
    if (method === '_codebuddy/agents/current')
      return { selection: selection(), effective: selected, pending: false };
    if (method === '_codebuddy/agents/select') {
      selected = input.id ? profile : null;
      return { selection: selection(), effective: selected, pending: false };
    }
    if (method.endsWith('/goal/get')) return { goal: null };
    if (method.endsWith('/plan/get')) return { plan: { active: false } };
    throw new Error(`Unexpected composer fixture request: ${method}`);
  },
};
export async function getAcpClient() {
  return client;
}
export async function getAcpControlClient() {
  return client;
}
export function isAcpRecovering() {
  return false;
}
export async function getAcpInitializeResponse() {
  return { capabilities: {} };
}
