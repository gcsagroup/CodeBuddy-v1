import { DEFAULT_AGENT_PRESETS } from './agent-presets.mjs';

const role = key => DEFAULT_AGENT_PRESETS.find(item => item.key === key).profile;
const slot = (id, key, duty, overrides = {}) => ({ id, profile: role(key), duty, overrides });
const instructions = '按实际任务决定自己完成还是委派，不要求全员出场。委派提供当前目标、必要背景、限制和验收证据；保留返回的成员ID，配置兼容时继续原成员。共享文件和接口安排一个修改者；其他成员可调查、审查、验证。成员报告是待核材料，主智能体结合真实回执交付；任务结束不代表产物已验收。普通引导保留正在执行的工具，明确停止走现有停止流程。';
const developmentInstructions = '对开发与修复任务组织实际协作：工程师负责实现，QA 独立复现和验证；需求或接口需要澄清时再请产品经理、架构师参与。简单问答直接回答，不为凑人数启动成员。派单说明目标、边界、原始材料和交付要求，不强制全套 PRD 或架构文档。共享文件保持一个修改者，按实际依赖安排并行；测试与产品修改分清归属。保留原生返回的成员ID，配置兼容时继续同一成员，等待原生结果通知后核对产物和真实回执。缺陷反馈包含触发条件、预期和实际结果；没有新证据的反复修订应说明阻塞与剩余问题，不把轮次耗尽算作通过。普通引导、停止与继续沿用当前会话机制，不能用成员报告替代运行状态或权限判断。';

// Read-only compositions of existing profiles, never seeded into the user
// library. Bump the team revision when any shipped slot or instruction changes.
export const DEFAULT_AGENT_TEAMS = [
  { id: '842317d0-686a-4aae-969d-606d22000001', revision: 6, name: '开发交付团队', avatar: '🛠️',
    description: '由交付负责人组织工程实现与独立测试，按需补充产品和架构分析。', tags: ['开发实现', '独立测试', '交付核对'],
    examples: ['给列表加搜索和分页，清空搜索后能恢复完整列表。', '这个功能做到一半了，看看还差什么并继续完成。'],
    instructions: developmentInstructions + '按用户操作验证成功与失败恢复。涉及筛选和分页时，核对切换条件后的页码、空结果恢复和整页与末页的完整性。每次派单都说明用户限定的可写范围、待验版本和复现入口。已有实现者的文件由原作者修正。',
    main: slot('coordinator', 'delivery-coordinator', '负责分工、处理成员反馈、核对实际产物与证据，向用户交付结果和未完成项。'),
    members: [
      slot('requirements', 'product-manager', '梳理当前需求、边界、用户流程与验收条件，区分建议和已确认要求。'),
      slot('architecture', 'software-architect', '核对受影响的结构、接口、数据与兼容边界，给出必要方案和可实施的约定。'),
      slot('engineering', 'senior-developer', '按分配范围实现与修复，保留无关改动，完成相关自检并向 QA 交接产物和实际回执。', { name: '工程师', avatar: '🧑‍💻' }),
      slot('qa', 'qa-engineer', '独立复测提交版本，优先运行已有测试。仅在明确获准时改动测试或夹具，否则用内联命令补测，不创建临时文件。将缺陷交回工程师修复并复测，报告结果和未测项。'),
    ] },
  { id: '842317d0-686a-4aae-969d-606d22000002', revision: 6, name: '问题排查团队', avatar: '🔬',
    description: '复现故障，交叉核对原因与修复结果。遇到卡顿时按需评测。', tags: ['定位问题', '最小修复', '回归验证'],
    examples: ['查清保存失败的原因，修好后用同样的步骤复测。', '这个页面偶尔卡顿，先定位慢在哪一步。'],
    instructions: instructions + '从最小复现出发，交由调查和反证岗位核实竞争性解释；有性能疑点时再请评测成员做同条件对照。获准修复后由独立成员复测原场景，报告前后结果。没有新证据时不重复同一检查，说明缺口与尚不能确认的原因。',
    main: slot('coordinator', 'senior-developer', '核对症状与复现，综合独立调查，负责修复取舍与最终交付。', { name: '排查负责人', avatar: '🧭' }),
    members: [
      slot('evidence', 'senior-developer', '只读调查相关源码与日志，区分事实、推断和未知，给出可核对的位置。', { name: '源码调查员', avatar: '🔬' }),
      slot('review', 'senior-developer', '独立反驳根因假设和修复方案，查找遗漏边界及潜在回归，不修改文件。', { name: '方案审查员', avatar: '🧠' }),
      slot('verification', 'senior-developer', '按分配范围复现和验证，使用隔离夹具，报告实际命令与结果；不自行扩大产品改动。', { name: '复现验证员', avatar: '🎯' }),
      slot('performance', 'performance-benchmarker', '按需对照基线，保留同条件的耗时样本，区分稳定延迟和偶发波动。'),
    ] },
  { id: '842317d0-686a-4aae-969d-606d22000003', revision: 4, name: '界面优化团队', avatar: '🧑‍🎨',
    description: 'UI 设计师找出操作障碍，前端调整界面，QA 独立验证。', tags: ['界面优化', '窄屏适配', '键盘操作'],
    examples: ['把设置页调整得更好用，别挡住按钮。', '只评审这个页面的操作流程，列出问题和改法，不改代码。'],
    instructions: instructions + '先沿用户主流程列出问题、影响和优先级。仅要求评审时全员只读，不改文件。由前端实现，QA 在改动后独立复测主要操作、窄屏与键盘焦点。需要审批的操作交给负责人按原权限申请并实测。核对同一版本的操作记录。最终回复直接列出具体障碍、改前改后对照、各自的验证结果和未测项，让用户无需展开过程也能核对。不能用静态检查或构建成功代替交互结果。',
    main: slot('coordinator', 'ui-designer', '核对现有风格和实际障碍，确定改动范围，汇总问题清单、改前改后对照和验证结果。'),
    members: [
      slot('frontend', 'frontend-developer', '获授权后负责界面实现，处理长文案、按钮遮挡、焦点和失败恢复，交接可验证版本。'),
      slot('qa', 'qa-engineer', '独立操作改动后的界面，复测主流程、窄屏、缩放、键盘和异常恢复，反馈未解决的问题。'),
    ] },
  { id: '842317d0-686a-4aae-969d-606d22000004', revision: 3, name: '版本验收团队', avatar: '🎯',
    description: '按版本风险核对代码、接口、性能、文档和关键流程，列出交付阻断项。', tags: ['版本验收', '回归检查', '版本说明'],
    examples: ['看看这个版本能不能交给用户，列出阻断项和未测范围。', '核对已知问题和回归结果，整理版本说明，不要发布。'],
    instructions: instructions + '锁定待验版本、范围与已知故障。按变更风险安排相关成员，独立复核关键结果。验收以检查为主，不自行修复、签名、发布或上传。逐项列出阻断项、已知故障、实际检查和证据、未测范围及版本说明。缺少有效证据时保留待验状态，不将成员回复当成通过。',
    main: slot('coordinator', 'delivery-coordinator', '确定待验版本和风险，核实阻断项、证据与未测范围，交付验收结论和版本说明，不发布。'),
    members: [
      slot('review', 'code-reviewer', '只读审查版本差异，标明可能阻断交付的缺陷、触发条件和位置。'),
      slot('api', 'api-tester', '验证关键接口和旧客户端兼容性，报告可复现用例与实际结果。'),
      slot('performance', 'performance-benchmarker', '对关键操作做同条件基线比较，提供原始样本和适用范围。'),
      slot('documentation', 'technical-writer', '核对上手步骤与变更，整理版本说明、兼容影响和已知限制。'),
      slot('qa', 'qa-engineer', '独立复现已知故障，核查主要用户流程和回归证据的版本与有效性。'),
    ] },
];
