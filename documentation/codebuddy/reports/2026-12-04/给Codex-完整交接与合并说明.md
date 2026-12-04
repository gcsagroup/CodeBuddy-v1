# CodeBuddy 智能体阶段完整交接与合并说明

## 交付身份与范围

目录：`C:/Users/admin/Documents/ChatGPT/codebuddy-v1`。分支：`codex/custom-agent-teams-20261130`。最终代码HEAD：`2f4cbeb176358300f3ddb49d55568b8e6d900ca3`；本报告所在文档提交另计。**仅本地提交，未推送、未合并。** 没有新建分支/worktree、安装依赖、替换系统Node或重建node_modules。

当前本地缓存 `origin/main=77db4b63cb9bdef191d3ba9bb60142bf36373adb`，同时为merge-base。未fetch，不能称远端最新状态。该基线后有32个代码提交，完整列表、每次实际文件见[提交范围](./提交范围与文件清单.md)。用户要求完整交接，因此不仅列最后一次UI补丁；但也不把之前27个提交伪称本次新写。

当前目标：同一份可自定义智能体可主用/被委派，默认主也可发现保存库并自行选合适角色；无合适项保留普通子任务。角色是供给，不强制模型派工、选预设或追求数量。团队另外保留采用/成员关系，由父整合交付；用户已要求团队暂放。模型、指令和skill可配置，内部工具默认由系统管理，不能为适配外国专家扩大父会话权限。

本次收尾5个独立代码提交：

| 提交 | 内容 |
| --- | --- |
| `4aa10082` | 正常补充/引导/排队沿用原权限，删除额外逐次复核层；同步事实所有权历史说明 |
| `99510dd4` | 能力诊断按每项effective scope，只有完整skill发现/明确MCP错误才报缺失 |
| `23fcf164` | 可选tags跨profile、team、draft、catalog、采用快照兼容透传及验证 |
| `821f5086` | 智能体/团队界面、头像、标签、模型/skill设置、本地化、旧重复设置入口移除、下拉/列表/保存交互修复 |
| `2f4cbeb1` | 子会话恢复顺序、运行入口与头像定位、完成操作呈现、长消息收起展开的阅读位置与动效 |

这些提交按顺序依赖前面的统一库/原生成员基础，不建议只挑一个大UI提交后用类型补丁凑编译。尤其头像Catalog、LICENSE的raw import、120个PNG、新组件、CSS和16语言消息必须成套带入。

## 当前仍dirty，不可误吸收

以下3个跟踪文件保留之前改动，没有纳入上述5个提交：

```text
documentation/codebuddy/decisions/ADR-003-windows-pwsh-byte-stream.md
runtime/harness/windows-pwsh-codec.mjs
runtime/tests/windows-pwsh-codec-failure.test.mjs
```

它们属于之前子任务命令准备预算/编码调查，有自己的有效与失败记录，详见[控制偶发失败报告](./evidence/research/subagent-control-flakes-20261203/根因与验证报告.md)。不要直接reset，也不要git add .。本次自动检查在这个既有dirty worktree上完成；没有对纯Git HEAD另建checkout重跑。因此**提交内容、待处理codec切片、自动验证环境、产品验收**分别说明，不能宣称干净HEAD完整桌面已验。

未跟踪的`.local/`、`ui/desktop/.local/`、`.agents/`、`.workbuddy/`和不属本批的11/9、11/10报告仍保留。原始夹具、模型会话、profile、凭据不提交。本次仅按用户要求将42份经过选择的报告原字节复制为交接证据，有SHA清单。

## 已确认根因和改动边界

### 1. 委派可发现性

`4f42f0d1`及其前置提交已经存在：CBD compact组装首包时，把通用委派完整创建参数藏到工具搜索之后；模型可能看到了候选，但创建成本更高。现有官方assembly/工具入口内恢复可见性，仍按scope、delegation、深度等过滤，不恢复旧Rust Agent、不另造调度器、不强制派工。保存角色查询、读取、真实采用和普通子任务都保留。

不要把实验命名混淆：12/3“委派发现B入口修复”保留，额外用途前缀C撤回；后来的“交接去重A/B/C”是另一实验，用户选择保留其A。两者不是互相回滚。

### 2. 插话后额外审批

driver曾根据原生补充事件/queued来源设`supplementReceived`，将允许操作升级ask；Compat还禁止复用许可并展示previousReceipts巨量JSON，只能允许此次。这正对应用户截图。现删除该附加层，不删除原生ask/deny、安全确认、当前权限模式、会话许可失效、沙箱或成员限制。

现有原生日志/回执继续作为模型材料；不因删审批层重放未知动作，也不把历史JSON交给用户代替模型逐项做任务核对。事实owner说明在`CODEPRO_FACT_AUTHORITY_ZH_CN.md`的12/4段，旧11/16逐次补充规则标为历史撤销。合并时不能只保留旧段落而丢新覆盖关系。

### 3. 标签/旧配置/能力诊断

`AgentProfile.tags?: string[]`：最多16个原始条目、单项不超过200字符，非字符串/空白拒绝，trim去重保序。缺省不补字段，空数组明确清空。现有revision、adoption和草稿/团队校验负责持久化；返回标签数组隔离，不能从返回对象改掉采用定义。tags只参与显示和词法候选，不裁决意图、权限或派发。

旧tools/mcpTools/capabilityModes/delegation继续校验和执行；界面不再让用户勾内部工具，不等于清空旧限制或给权限。`mainAgentUnavailable`按每项scope诊断：不完整snapshot不能认定缺skill，未连接MCP不能直接判坏；真正读取失败/完整目录缺失/明确error仍可见。不为打开菜单启动模型/服务。

### 4. 详情、编辑与保存

- 卡片点击进入详情，卡片应用入口明确；不把所有表单/长指令默认摊开。页面沿现有Modal、Select和消息组件，新增拆分组件只负责展示/编辑，不写Host状态。
- 编辑页仅取消/保存，保存不select、不启动任务。个人智能体保存没有operationId：未知ACK保留草稿，阻断盲重试并提供检查库/返回草稿入口；团队save-batch则沿既有operationId查询/重试，不盲建第二次请求。Overview/卡片应用仍是明确操作，失败可单独重试，不重复保存。
- builtin自定义开独立草稿、新身份，原模板不覆盖；按钮叫“自定义”，不默认加“副本”。现有我的团队显式复制菜单保留为单独动作。
- RolePicker长描述原来`line-clamp-2 block`冲突，实际长到约431px；删冲突display，内容不裁掉存储，只显示两行并保留搜索。
- 标签复用react-select/creatable，不新增依赖。menu portal放在最近Dialog内，fixed定位、auto placement，防披露容器裁剪且保留焦点约束；DropdownIndicator保留innerProps和menuIsOpen旋转，保存中disabled也保护回调。不能改回原生fieldset就以为React Select所有交互已禁用。
- Dialog的transform/translate及动画定位已有配套CSS，别独立改portal却恢复会改变fixed基准的transform。用户已明确不接受黑框、强加深色底、原生三角箭头和+N；不要借合并重新设计风格。
- 120头像出自Fluent Emoji固定commit，4,363,142 bytes，120/120 SHA吻合，MIT许可证及manifest已提交。不是AI生成素材，不遗漏license raw依赖。

### 5. 聊天与子面板

状态来自原生子会话信息和稳定ID，BaseChat/WorkspaceSubagents消费，不新增轮询或扫描自然语言判运行。运行入口与主状态同行，头像对应实际子会话；点击导航到该子会话/当前位置，重复点击同目标不重开一套面板。

恢复历史中的原生终态顺序与最新活动分别保留，不能把“曾停止”覆盖正在继续。子面板完整执行结束后再呈现朗读/时间/复制等操作，尽量与主界面一致。MessageTextPreview统一主/子长气泡，原文、编辑、复制、历史不截断；UI展开/收起只改变呈现。

ScrollArea复用原disclosure anchor，短暂逐帧补偿，连续稳定两帧结束；滚轮/导航/卸载/关闭跟随沿原清理，不维持永久rAF。旧实现切换偏移约544–547px，当前独审四次最大<0.5px，仅能证明该阅读锚点缺陷的改善，不能证明所有Electron/GPU白屏都消失。

## 最容易冲突的文件和处理方式

| 路径/链路 | 为什么冲突概率高 | 合并原则 |
| --- | --- | --- |
| `runtime/harness/driver.mjs`、`runtime/compat.mjs` | 输入、审批、团队及恢复都经过这里 | 保留原权限owner，删除的supplementReview不能被旧功能合回；诊断scope变更是另一提交，不以整文件覆盖 |
| profile/team/draft schema、agent-catalog、subagent-templates | 同一角色在保存、团队、子委派、草稿和检索中复用 | 可选tags缺省兼容，采用版本冻结；不让标签变工具授权；旧限制不丢 |
| `CustomAgents.tsx`、`AgentTeams.tsx`、新拆分组件和`agentTeams.css` | 原单体UI和新详情/编辑/草稿重试状态交织 | 保留owner/revision和unknown保护，团队另有operationId重试；按完整组件依赖合，不从截图重写业务 |
| `RecipeModelSelector.tsx`、`ui/Select.tsx`、ModelsBottomBar | 默认/固定模型、清除、继承、提供商失败、思考能力共享 | 沿现有独立推理配置，清除与下拉不并排误操作；不要硬塞不存在的模型/思考档 |
| `AgentConfigurationFields.tsx`、SubagentTemplateSettings | 新配置简化与旧限制兼容容易被当删除数据 | 仅去内部工具编辑及重复入口，保留限制执行、并行数/深度和旧字段读写 |
| ACP notifications、subagentConversation、message types | 冷恢复和新通知可能被分别修补 | 原生事件身份/终态为事实，不用UI文案判断；保留路径、权限及read-only边界 |
| BaseChat、ProgressiveMessageList、WorkspacePanel、ScrollArea | 状态行、滚动、搜索、子会话导航共享 | 复用同一ID与owner，手动滚动优先，不把错误隐藏测试改成弱断言 |
| 16语言messages及agentMessages/teamMessages | 大量增量、原键顺序和生成英文 | 对比键/占位符，不能用单个旧语言快照覆盖别的dirty；compile仅生成忽略产物 |
| `CODEPRO_FACT_AUTHORITY_ZH_CN.md` | 多阶段追加历史规则 | 按日期覆盖语义保留历史，不让旧逐次审批规则复活 |

完整文件枚举见[提交文件清单](./提交范围与文件清单.md)。本分支相对缓存主线32个提交，不等于要求组长现在无条件合并全部；先核目标分支已有实现/重复提交，再按依赖处理。没有授权替组长merge或push。

## 实际验证及边界

[最终验证记录JSON](./最终验证记录.json)；阶段原报告各自保留时间与源码hash。当前最终前端23文件378项通过，所有最终断言均passed，无skip；不能叠加早先74、35、8等重复运行凑总数。

| 检查 | 命令/入口 | 结果 | 证明范围 |
| --- | --- | --- | --- |
| 前端最终门禁 | 下方Vitest完整选择 | exit0，23文件378项 | 真实组件/事件与合约模拟，非完整桌面 |
| 最新菜单/角色列表 | Playwright agent-tags.browser.spec | exit0，4/4，24.9s | 实际React、CSS、Radix Dialog及Edge离线；1000×760、420×600菜单可见/可点/键盘/Esc，长角色两行 |
| 气泡浏览器 | 既有scroll-area.browser.spec中的披露场景 | exit0，3/3 | 鼠标/键盘、快速反向、reduced motion；不与本次4项混为同一轮 |
| 权限 | node --test 下列5文件 | exit0，26/26 | 正常补充不加问，原生长工具/子权限、会话许可、stop/continue/恢复和连接隔离 |
| 标签后端 | 6文件阶段相关目标 | exit0，52不同用例 | Host/Harness、保存采用、父子/团队/草稿，确定性loopback模型；不是在线模型 |
| 能力诊断定向 | node --test --test-name-pattern "role diagnostics follow each effective scope" runtime/harness/test/capabilities.test.mjs | exit0，1/1 | 完整/不完整发现、各scope及不启动模型 |
| TypeScript | 本地typescript/bin/tsc --noEmit | exit0 | 类型，不等于Electron构建 |
| ESLint | 已改UI文件，本地eslint/bin/eslint.js --max-warnings 0 --no-warn-ignored | exit0 | 定向静态检查 |
| i18n | node scripts/i18n-check.js；node scripts/i18n-compile.js | 均exit0 | 提取一致性/编译；不是全语言旧键齐全 |
| detector/头像/diff | 既有Impeccable detect --json；manifest SHA；git diff --check | exit0，[]；120/120；exit0 | 机械检查，不作主观审美PASS |

从`ui/desktop`执行已授权的现有本地工具，未通过pnpm安装层改工具链。最终Vitest选择：

```powershell
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 `
  src/components/custom-agents `
  src/components/recipes/shared/RecipeModelSelector.test.tsx `
  src/components/settings/models/ModelsAndRuntimeSettings.test.tsx `
  src/components/settings/models/SubagentTemplateSettings.test.tsx `
  src/components/settings/models/SubagentLimitsSettings.test.tsx `
  src/components/settings/models/bottom_bar/ModelsBottomBar.test.tsx `
  src/components/BaseChat.readonly.test.tsx `
  src/components/ProgressiveMessageList.test.tsx `
  src/components/UserMessage.test.tsx `
  src/components/ui/scroll-area.test.tsx `
  src/acp/subagentConversation.path.test.ts `
  src/acp/__tests__/gooseSessionNotifications.test.ts `
  src/workspace-panel/WorkspaceSubagents.test.tsx `
  src/workspace-panel/WorkspaceSubagent.test.tsx `
  src/workspace-panel/WorkspacePanel.test.tsx `
  --reporter=default --reporter=json `
  --outputFile.json=../../.local/research/agent-ui-dropdown-20261204/final-ui-tests.json
node ../node_modules/@playwright/test/cli.js test tests/e2e/agent-tags.browser.spec.ts --reporter=line
node ../node_modules/typescript/bin/tsc --noEmit
node scripts/i18n-check.js
node scripts/i18n-compile.js
```

从仓库根目录，阶段权限及标签目标：

```powershell
node --test runtime/tests/supplement-review.test.mjs runtime/tests/native-permissions.test.mjs runtime/tests/builtin-session-approval.test.mjs runtime/tests/approval-call-isolation.test.mjs runtime/tests/permission-scope.test.mjs
node --test runtime/tests/agent-profiles.test.mjs runtime/tests/agent-library-adoption.test.mjs runtime/tests/agent-members.test.mjs runtime/tests/agent-teams.test.mjs runtime/tests/agent-drafts.test.mjs
node --test runtime/tests/agent-library-adoption.test.mjs runtime/tests/agent-library-paging-harness.test.mjs
```

后两命令共享8项adoption，合计52不同用例，不是60。最终数组隔离修复后另重跑8项，仍不再加一次分母。最后一次前端单测中JSDOM的HTMLMediaElement.pause未实现提示未形成失败，不称真实音频验收。

最后菜单修复有红→绿证据：旧箭头transform不变、实际elementFromPoint命中不到被裁切菜单、长描述约430.69px超过两行目标，最终4项均绿。早期夹具漏CSS/漏实际onEscapeKeyDown导致的失真已纠正，不把它们冒充产品根因。动画退出在JSDOM需显式animationend；断言closed state后再等卸载，不删原合同。

独立审查已覆盖权限、UI状态与保存重试、配套资源依赖、最新portal及列表/按钮修复，没有留下已知必须修改的源码阻塞。Tag的disabled问题已按审查修正并测保存中不能删改；这不等于所有桌面行为已验。

最后交接还做了独立只读核对：审查者发现个人保存与团队save-batch的operationId合同曾被合并描述，已分别修正，未改源码；核了32个集成提交/5个新提交、3个codec dirty、23文件378结果、12角色技能字段，并抽查8份跨阶段报告SHA吻合。唯一事实finding已关闭，没有新增模型或产品测试。

### 源码预览/桌面尚缺

标准`start-preview.ps1`在12/4 14:19:41启动现有隔离profile `.local/unified-agent-library-default-live-20261202`，后端57051、启动runtime PID54216，source/current启动hash均`7ce545682f5204ec80408694e35e6cc8d2296a2e598d915f8c068c114371941f`。此为当时启动收据，不保证交接时进程仍存活；前端随后由本worktree HMR。不是安装包。

当时真实窗口已打开；用户短暂授权后CU收到物理Esc并停止，此后未继续CU。最终新增的菜单/列表由真实Edge离线组件复测，不是直接操作CBD窗口。**最新标签保存、子入口、在线插话权限的整套桌面闭环未完成，不能写产品PASS。** 也未补全GLM/Kimi/MiniMax等多模型矩阵。

## 专家适配的关键勘误

用户最后指出WBD专家未配好skill；已只读核对，不按先前报告自述认定完整。见[逐角色技能表](./专家技能配置缺口.md)及[结构化清单](./专家技能配置核对.json)。12角色10个未显式配置，公共库12目录存在不等于逐角色配套/发现/执行；部分“自动集成”文字不成立。当前代码安全审查专家已被用户改为rev2，不能用旧导入rev1覆盖。

历史WBD专家实验是**CBD内容适配**，不是WBD原版/完整plugin；保留结果，但不得拿它判断完整原版专家强弱。被放弃的PPT是未完成宿主依赖适配后跳过，不是题目失败。六人数据团队另有实际技能读取证据和TIMEOUT终态，不能被“所有都是纯提示词”一笔抹去。

正式产品未内置这12份第三方角色和12技能资源，均为隔离验收数据。要发给组长继续用，先补依赖/可移植路径/来源许可、使用回执及相应采用版本，不能提交整个profile或拷私密插件原件。当前收尾没有做这一实施，也没有把skill名称硬塞进profile假装完成。

## 尚未解决与后续顺序

1. 专家配套技能：先做每角色声明→发现/读取→资源/工具依赖→真实调用→题目复测，保护用户编辑。第三方依赖未知如实记录，不给产品强加“未验证”标。
2. 最新桌面闭环：在包含上述代码与已决定codec切片的同一worktree，用正式入口重启并确认身份后验收。不要用别的checkout、旧桌面或DOM修改作通过证据。
3. `spawn EPERM`正式接入：隔离候选Node已37/37对原版23/37，npm3/3、两个控制v2路径通过；它是未合并上游PR回移的私有构建，不是正式修复。系统Node/PATH/SDK/活动窗口没改。若接入，需单独决定Node/npm打包与来源、DACL owner、回滚、真实受限与GUI验收，不借隔离授权直接发布。
4. 重并发前提超时与codec dirty：保留各批失败、迟到marker和被否定方案。现有63/63或9/9不抹去112/126、111/126等；子场景未启动不能算Stop/引导已测。
5. 团队：用户暂放。保留成员复用、独审、修后复检、父收口；没有证据支持把QA自然语言当完成门禁或通用去重指导替代A。分工需围绕独立交付/写入范围，不能让多人同时改同文件或提前清共享临时资料。
6. 角色筛选：代码安全审查/测试设计小样本有帮助，架构师55持平只是候选；Horizon审批受阻未评，UI真实视觉未评。全能主用角色不按委派频次删除，普通child也合法。不为追求更多子任务继续加提示。
7. 旧13语言各4个sessionDraft缺键、安装包、完整多模型和更广泛压力另行验收。最新378项与42份报告不构成全产品无缺陷证明。

## 交接数据怎么核

[阶段判断](./阶段数据与现阶段结论.md)、[历史全表](./历史测试全表.md)、[42份原报告索引](./证据索引.md)、[SHA清单](./evidence-manifest.json)。覆盖基础两轮、coding/库存、浏览器三团队、看板三团队+两单人、交接AB/ABC、A五题、22次库设计对照、WBD内容专家15次、数据团队、偶发控制/EPERM、最后UI/权限。

本次不再单独给所有历史运行评分。来源已经评分的逐次保留；未评、无交付、受阻、混入错误思考参数或执行污染的分别保留，不补造统一平均。原始日志/请求/生成项目仍在.local，导出的是可读审查和数值报告，不是声称全部原件已随Git转移。任何新的宣传结论先核对应的版本、模型、审批、工具与验收路径。

归档格式检查补充：源码及新写交接的diff check通过；将历史报告原字节加入暂存后，完整`git diff --cached --check`仅报原`role-effectiveness-20261204/筛选报告.md:161`末尾空行。为保持原报告SHA不变保留这一个既有格式问题，不归为产品测试失败，也不把完整归档diff检查说成exit0。
