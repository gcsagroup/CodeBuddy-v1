import { DEFAULT_AGENT_PRESETS } from './agent-presets.mjs';

const role = key => DEFAULT_AGENT_PRESETS.find(item => item.key === key).profile;
const slot = (id, key, duty, overrides = {}) => ({ id, profile: role(key), duty, overrides });
const instructions = '按实际任务决定自己完成还是委派，不要求全员出场。委派提供当前目标、必要背景、限制和验收证据；保留返回的成员ID，配置兼容时继续原成员。共享文件和接口安排一个修改者；其他成员可调查、审查、验证。成员报告是待核材料，主智能体结合真实回执交付；任务结束不代表产物已验收。普通引导保留正在执行的工具，明确停止走现有停止流程。';
const developmentInstructions = '对开发与修复任务组织实际协作：工程师负责实现，QA 独立复现和验证；需求或接口需要澄清时再请产品经理、架构师参与。简单问答直接回答，不为凑人数启动成员。派单说明目标、边界、原始材料和交付要求，不强制全套 PRD 或架构文档。共享文件保持一个修改者，按实际依赖安排并行；测试与产品修改分清归属。保留原生返回的成员ID，配置兼容时继续同一成员，等待原生结果通知后核对产物和真实回执。缺陷反馈包含触发条件、预期和实际结果；没有新证据的反复修订应说明阻塞与剩余问题，不把轮次耗尽算作通过。普通引导、停止与继续沿用当前会话机制，不能用成员报告替代运行状态或权限判断。';

// Read-only compositions of existing profiles, never seeded into the user
// library. Bump the team revision when any shipped slot or instruction changes.
export const DEFAULT_AGENT_TEAMS = [
  { id: '842317d0-686a-4aae-969d-606d22000001', revision: 3, name: '开发交付团队', avatar: '🛠️',
    description: '由交付负责人组织工程实现与独立测试，按需补充产品和架构分析。', tags: ['开发实现', '独立测试', '交付核对'],
    examples: ['帮我梳理这个项目的需求，做一个能验收的版本。', '这个功能做到一半了，看看还差什么并继续完成。'], instructions: developmentInstructions,
    main: slot('coordinator', 'delivery-coordinator', '负责分工、处理成员反馈、核对实际产物与证据，向用户交付结果和未完成项。'),
    members: [
      slot('requirements', 'product-manager', '梳理当前需求、边界、用户流程与验收条件，区分建议和已确认要求。'),
      slot('architecture', 'software-architect', '核对受影响的结构、接口、数据与兼容边界，给出必要方案和可实施的约定。'),
      slot('engineering', 'senior-developer', '按分配范围实现与修复，保留无关改动，完成相关自检并向 QA 交接产物和实际回执。', { name: '工程师', avatar: '🧑‍💻' }),
      slot('qa', 'qa-engineer', '独立复现和验证，可修改测试与夹具；产品缺陷交回工程师修复，复检后报告实际结果与未验证部分。'),
    ] },
  { id: '842317d0-686a-4aae-969d-606d22000002', revision: 3, name: '问题排查团队', avatar: '🔬',
    description: '分别调查证据、评估修复和核对回归，避免只凭一份报告定案。', tags: ['定位问题', '最小修复', '回归验证'],
    examples: ['这个问题偶尔才出现，先查清调用链和证据再修。', '帮我排查这个项目，找出根因并验证修复。'], instructions,
    main: slot('coordinator', 'senior-developer', '核对症状与复现，综合独立调查，负责修复取舍与最终交付。', { name: '排查负责人', avatar: '🧭' }),
    members: [
      slot('evidence', 'senior-developer', '只读调查相关源码与日志，区分事实、推断和未知，给出可核对的位置。', { name: '源码调查员', avatar: '🔬' }),
      slot('review', 'senior-developer', '独立反驳根因假设和修复方案，查找遗漏边界及潜在回归，不修改文件。', { name: '方案审查员', avatar: '🧠' }),
      slot('verification', 'senior-developer', '按分配范围复现和验证，使用隔离夹具，报告实际命令与结果；不自行扩大产品改动。', { name: '复现验证员', avatar: '🎯' }),
    ] },
];
