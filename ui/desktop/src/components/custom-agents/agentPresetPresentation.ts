import { defineMessages } from '../../i18n';

// Starter requests are presentation copy, not role instructions or capability claims.
export const agentStarterMessages = defineMessages({
  develop: {
    id: 'agentStarter.develop',
    defaultMessage: 'Help me implement a feature in this project. I will provide the requirements.',
  },
  debug: {
    id: 'agentStarter.debug',
    defaultMessage: 'Help me find the cause of this bug and fix it.',
  },
  frontend: {
    id: 'agentStarter.frontend',
    defaultMessage: 'Help me build this page using the existing project components.',
  },
  interaction: {
    id: 'agentStarter.interaction',
    defaultMessage: 'This interaction feels awkward. Help me improve it.',
  },
  design: {
    id: 'agentStarter.design',
    defaultMessage: 'Review this interface and suggest specific layout improvements.',
  },
  flow: {
    id: 'agentStarter.flow',
    defaultMessage: 'Help me make this workflow easier for a first-time user.',
  },
  requirements: {
    id: 'agentStarter.requirements',
    defaultMessage: 'Turn my idea into a clear scope, user flow and acceptance criteria.',
  },
  priorities: {
    id: 'agentStarter.priorities',
    defaultMessage: 'Review these requests and help me decide what to build first.',
  },
  data: {
    id: 'agentStarter.data',
    defaultMessage: 'Analyze this dataset and explain the findings with supporting calculations.',
  },
  quality: {
    id: 'agentStarter.quality',
    defaultMessage: 'Check this dataset for missing values, duplicates and calculation issues.',
  },
  write: {
    id: 'agentStarter.write',
    defaultMessage: 'Turn these materials into a complete draft for my intended audience.',
  },
  edit: {
    id: 'agentStarter.edit',
    defaultMessage: 'Polish this draft while keeping its facts and original meaning.',
  },
  delivery: {
    id: 'agentStarter.delivery',
    defaultMessage: 'Help me deliver this project, from implementation through review and handoff.',
  },
  handoff: {
    id: 'agentStarter.handoff',
    defaultMessage: 'Review the project progress and organize what remains before delivery.',
  },
  tagPlan: {
    id: 'agentStarter.tagPlan',
    defaultMessage: 'Outline a practical plan for {topic}, including the first step and success criteria.',
  },
  tagReview: {
    id: 'agentStarter.tagReview',
    defaultMessage: 'Review my approach to {topic} and suggest fixes for overlooked issues.',
  },
  architecture: {
    id: 'agentStarter.architecture',
    defaultMessage: 'Review the current architecture and propose a practical plan for this change.',
  },
  tradeoffs: {
    id: 'agentStarter.tradeoffs',
    defaultMessage:
      'Compare these technical options, including their costs and compatibility risks.',
  },
  test: {
    id: 'agentStarter.test',
    defaultMessage: 'Test this feature and report reproducible defects and remaining risks.',
  },
  regression: {
    id: 'agentStarter.regression',
    defaultMessage: 'Check this change for regressions in the main workflows and edge cases.',
  },
});

export const agentStarterKeys: Record<string, (keyof typeof agentStarterMessages)[]> = {
  'senior-developer': ['develop', 'debug'],
  'frontend-developer': ['frontend', 'interaction'],
  'ui-designer': ['design', 'flow'],
  'product-manager': ['requirements', 'priorities'],
  'data-analyst': ['data', 'quality'],
  'content-creator': ['write', 'edit'],
  'delivery-coordinator': ['delivery', 'handoff'],
  'software-architect': ['architecture', 'tradeoffs'],
  'qa-engineer': ['test', 'regression'],
};
