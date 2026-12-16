import { SPEECH_ENABLED } from '../../updates';

export type SettingsPageId =
  | 'imports'
  | 'app'
  | 'models'
  | 'chat'
  | 'security'
  | 'archives'
  | 'memory'
  | 'auth'
  | 'keyboard'
  | 'pets';

export type SettingsGroupId = 'common' | 'ai' | 'connections';

export interface SettingsNavigationItem {
  id: SettingsPageId;
  group: SettingsGroupId;
  label: string;
  description: string;
  keywords: string[];
}

export const settingsNavigationItems: SettingsNavigationItem[] = [
  {
    id: 'imports',
    group: 'connections',
    label: 'Import and export',
    description: 'Codex and Claude Code skills and MCP import',
    keywords: [
      'import',
      'export',
      '导出',
      '导入与导出',
      '匯出',
      'skills',
      'MCP',
      'Codex',
      'Claude',
      '导入',
      '匯入',
      '技能',
      '工具',
      '共享',
    ],
  },
  {
    id: 'app',
    group: 'common',
    label: 'General',
    description: 'Application, appearance, language, notifications, and updates',
    keywords: [
      'application',
      'appearance',
      'language',
      'notification',
      'update',
      'theme',
      'zoom',
      'font',
      'typography',
      '字号',
      '字號',
      '字体',
      '字體',
      '缩放',
      '縮放',
      '应用',
      '外观',
      '语言',
      '通知',
      '更新',
      '主题',
      '强调色', '蓝色', '黑色', '费用', '休眠', 'accent', 'sleep', 'cost',
    ],
  },
  {
    id: 'keyboard',
    group: 'common',
    label: 'Keyboard shortcuts',
    description: 'Global, application, search, and window shortcuts',
    keywords: ['keyboard', 'shortcut', 'hotkey', '键盘', '鍵盤', '快捷键', '快捷鍵'],
  },
  {
    id: 'pets',
    group: 'common',
    label: 'Virtual pets',
    description: 'Desktop companion and task notifications',
    keywords: ['pet', 'companion', '宠物', '寵物'],
  },
  {
    id: 'models',
    group: 'ai',
    label: 'Models and runtime',
    description: 'Active model, local runtime, and custom model connections',
    keywords: [
      'model',
      'provider',
      'local inference',
      '外部服务器', '外部伺服器', 'external server', 'backend', 'ACP',
      'ollama',
      'endpoint',
      'runtime',
      '模型',
      '模型与运行', '子智能体', '子 Agent', '子智能體', 'subagent', 'context',
      '上下文', '压缩', '輸出', '输出', '图片', '识图', '服务商',
      ...(SPEECH_ENABLED ? ['语音', '語音', 'speech'] : []),
      '本地部署',
      '本機部署',
      '端点',
      '端點',
      '运行环境',
      '執行環境',
    ],
  },
  {
    id: 'chat',
    group: 'ai',
    label: 'Behavior and responses',
    description: 'Default mode, CodeBuddy rules, and tool process display',
    keywords: [
      'chat',
      'mode',
      'response',
      'style',
      'response style',
      'global rules',
      'global instructions',
      'codebuddy instructions',
      'codebuddy rules',
      '规则',
      '規則',
      'agents.md',
      '聊天',
      '行为与回答', '消息', '后续消息', '工具详情', '展开', '折叠', '插话', '排队', '引导', 'queue', 'steer',
      '模式',
      '回答',
      '行为',
      '行為',
      '工具过程',
      '工具過程',
      '全局规则',
      '全域規則',
      '用户规则',
      '使用者規則',
    ],
  },
  {
    id: 'security',
    group: 'connections',
    label: 'Security and permissions',
    description: 'Prompt-injection detection and action-time tool permissions',
    keywords: ['prompt injection', 'permission', 'security', '提示注入', '权限', '安全与权限', '防护', '權限', '安全'],
  },
  {
    id: 'archives',
    group: 'common',
    label: 'Archived chats',
    description: 'Search and restore archived conversations',
    keywords: ['history', '归档', '封存', '恢复', '還原', '历史记录', '歷史紀錄', '聊天'],
  },
  {
    id: 'memory',
    group: 'ai',
    label: 'Memory',
    description: 'Project memory and automatic personalization',
    keywords: [
      'memory',
      'project',
      'recall',
      'personalization',
      '记忆',
      '記憶',
      '项目',
      '專案',
      '习惯',
      '習慣',
    ],
  },
  {
    id: 'auth',
    group: 'connections',
    label: 'Accounts and credentials',
    description: 'Connected accounts and locally stored credentials',
    keywords: [
      'authentication',
      'credential',
      'account',
      'github',
      'token',
      'secret',
      '账号',
      '帳號',
      '凭据',
      '憑證',
      '密钥',
      '金鑰',
    ],
  },
];

const legacySectionToPage: Record<string, SettingsPageId> = {
  imports: 'imports',
  pets: 'pets',
  update: 'app',
  app: 'app',
  models: 'models',
  'local-inference': 'models',
  modes: 'chat',
  styles: 'chat',
  tools: 'chat',
  chat: 'chat',
  security: 'security',
  permissions: 'security',
  advanced: 'chat',
  sharing: 'models',
  prompts: 'chat',
  keyboard: 'keyboard',
  auth: 'auth',
  archives: 'archives',
  memory: 'memory',
};

export function resolveSettingsPage(section: string | undefined): SettingsPageId | undefined {
  return section ? legacySectionToPage[section] : undefined;
}

export function matchesSettingsQuery(item: SettingsNavigationItem, query: string): boolean {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return true;

  return [item.label, item.description, ...item.keywords].some((value) =>
    value.toLocaleLowerCase().includes(normalized)
  );
}
