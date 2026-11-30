import { DEFAULT_AGENT_PRESETS } from './agent-presets.mjs';

const role = key => DEFAULT_AGENT_PRESETS.find(item => item.key === key).profile;
const slot = (id, key, duty, overrides = {}) => ({ id, profile: role(key), duty, overrides });
const review = { capabilityModes: { tools: 'selected', skills: 'inherit', mcpServers: 'selected' },
  tools: ['read', 'read_image', 'glob', 'grep', 'working_directory'], mcpServers: [], delegation: false };
const instructions = '按实际任务决定自己完成还是委派，不要求全员出场。委派提供当前目标、必要背景、限制和验收证据；保留返回的成员ID，配置兼容时继续原成员。共享文件和接口安排一个修改者；其他成员可调查、审查、验证。成员报告是待核材料，主智能体结合真实回执交付；任务结束不代表产物已验收。普通引导保留正在执行的工具，明确停止走现有停止流程。';

// Read-only compositions of existing profiles, never seeded into the user
// library. Bump the team revision when any shipped slot or instruction changes.
export const DEFAULT_AGENT_TEAMS = [
  { id: '842317d0-686a-4aae-969d-606d22000001', revision: 1, name: '开发交付团队', avatar: '🛠️',
    description: '从需求梳理到实现与独立审查，按需配合完成项目改动。', tags: ['需求梳理', '开发实现', '独立审查'],
    examples: ['帮我梳理这个项目的需求，做一个能验收的版本。', '这个功能做到一半了，看看还差什么并继续完成。'], instructions,
    main: slot('coordinator', 'senior-developer', '负责理解目标、安排写入分工、推进实现并核对交付。简单任务直接处理。'),
    members: [
      slot('requirements', 'product-manager', '梳理当前需求、边界、用户流程与验收条件，区分建议和已确认要求。'),
      slot('frontend', 'frontend-developer', '完成被明确分配的前端实现，与其他修改者先确认共享接口。'),
      slot('design', 'ui-designer', '审视实际界面和交互，给出适量、可实施的设计建议。'),
      slot('review', 'senior-developer', '独立审查已分配改动，只读核对证据，报告具体缺陷；不修改文件。', review),
    ] },
  { id: '842317d0-686a-4aae-969d-606d22000002', revision: 1, name: '问题排查团队', avatar: '🔬',
    description: '分别调查证据、评估修复和核对回归，避免只凭一份报告定案。', tags: ['定位问题', '最小修复', '回归验证'],
    examples: ['这个问题偶尔才出现，先查清调用链和证据再修。', '帮我排查这个项目，找出根因并验证修复。'], instructions,
    main: slot('coordinator', 'senior-developer', '核对症状与复现，综合独立调查，负责修复取舍与最终交付。'),
    members: [
      slot('evidence', 'senior-developer', '只读调查相关源码与日志，区分事实、推断和未知，给出可核对的位置。', review),
      slot('review', 'senior-developer', '独立反驳根因假设和修复方案，查找遗漏边界及潜在回归，不修改文件。', review),
      slot('verification', 'senior-developer', '按分配范围复现和验证，使用隔离夹具，报告实际命令与结果；不自行扩大产品改动。'),
    ] },
];
