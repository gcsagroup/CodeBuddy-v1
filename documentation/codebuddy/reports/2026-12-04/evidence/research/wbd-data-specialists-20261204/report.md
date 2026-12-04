# WBD 数据分析六人团队：两组匹配实测

结论：默认主用组自然交付；完整团队组实际用了五个成员岗位，但以原生 `Request timed out` 失败收尾，没有完成最终交付。团队已落盘的指标与冻结 oracle 完全一致，默认组只有8个比率的六位舍入差异；两份正文都有重要推断越界，不能记为业务 PASS。当前证据支持借用独立重算、限定范围复核的方法，不支持把整套团队默认铺到这类小任务上；也不能把一次原生超时直接归咎于某个角色或提示词。

## 1. 对照条件与适配边界

这是 **CBD 原生团队编排适配**，不是 WBD 原版运行。来源为本机 `data-analysis` v1.0.0，六份角色原文与 `data-analysis-cn` 入口已读；原件路径及 SHA、字段变更见 `adaptation-diff.json`。

- 采用现有 `_codebuddy/teams/save-batch` 保存6个 profile 与 main+5岗位，通过 `_codebuddy/teams/select` 选择完整团队，使用现有 native subagent。没有新工具、协议或产品代码。
- 两组有完全相同的六角色、同一团队定义、相同技能、模型、权限和原始题目。ordinary 保持 default，没有增加委派提示；另一组显式选团队。默认内置角色/技能仍由同一 Host 提供。
- 原文八阶段流程、强制红队和岗位限制均保留。只移除 frontmatter 的宿主控制含义，将 name/profession 映射为 CBD 名称，`maxTurns:200`、配色/头像等不导入 Host；角色内 WBD `@references` 和工程师重复 SKILL_ROOT 前缀改为项目内真实技能路径。具体逐角色 diff 已落盘。
- `data-analysis-cn` 整目录10个资源字节均与原件吻合；两个实际会话都发现了各自项目内的技能入口，SKILL SHA `c103d49735111b6d593708eec203a465b5b3c8a270b58fa801a9c16f902c2261`。没有复制可选出图/PPT依赖，本题只要求 JSON、Markdown、重算脚本。
- 分析计算实际使用既有 Node v24.19.0。团队曾只探测到系统 Python3.14.7版本，未用它做分析；仓库 native Python3.12.14 的既有依赖回执只读复用，没有改 PATH、安装或启动 datakit。不能声称本轮验收了 datakit 的实际运行。
- 仅用授权的 `OLLAMA_API_KEY_2`，沿现有 launch 模式启动；工作请求实际为 `deepseek-v4.1-flash:1017` / high。两组各1次 none 请求的 system 明确为标题生成，max_tokens512且无工具，单独统计。

两组同题 prompt、15项输入（5份冻结题目材料+10份技能资源）、初始源码 hash、pack、provider route、runner、公开 save-batch 结果全部相同，独立 pairControls 均为 true。源码 revision `4f42f0d10e240af53d8f149f7eef1fa91872a7b1`，分支保持 `codex/custom-agent-teams-20261130`，原有 dirty 未动。没有外部任务期限，每组仅新开 r1 一次，没有为通过而重跑模型；同一次任务内的子会话续做和脚本多次复算完整保留。

## 2. 结题状态、调用与用时

| 项目 | ordinary | data-team |
|---|---:|---:|
| 实际主用 | default | 首席分析师 · Horizon，完整team |
| 终态 | 自然交付，runner exit0 | 原生TIMEOUT，runner exit1 |
| provider请求 | 53 high工作 + 1标题 | 255 high工作 + 1标题 |
| 墙钟秒 | 928.353 | 1986.521 |
| 审批等待并集秒 | 649.128 | 893.993 |
| 扣上述等待秒 | 279.225 | 1092.528 |
| shell审批 | 14 | 18 |
| 真实child数 | 1 | 5 |
| 原生inputTokens | 459,567 | 23,556,785 |
| 原生outputTokens | 83,292 | 385,181 |
| 原生cacheReadTokens | 1,838,592 | 2,442,368 |
| 原生totalTokens | 2,381,451 | 26,384,334 |

扣审批时间仍含工具、调度、并行成员及网络等待，不是纯推理/CPU耗时。usage直接聚合原生会话，未折算金额。团队消耗更多请求和上下文，结局又是未完成，不能将其与默认组当作“两份已完成成果”直接比较质量总分。

团队错误原文为 `LlmError: Request timed out.`，原生主会话含 TIMEOUT 的 error turn/end，随后还有 aborted 收尾；复核 child 为 `aborted(reason.kind=parent)`。虽然主会话后续收尾里出现 `aborted(reason.kind=user)` 枚举，本监督者没有发 cancel/Stop，不能据该枚举反推用户手动停止。具体上游超时根因本轮未扩查。

所有原生 turn 最终均已关闭，pending审批为0；这表示执行终端状态可归档，不表示所有turn都completed。失败文件保存在 `reports/terminal-project`，并由 `terminal-failure-artifacts.json` 标明 runner退出后归档；**没有改result或把它改称final-project**。主正文最后仍留“待复核官甄核填入”，最终复核未完成。

## 3. 核心指标与输入保护

复用旧 T03 原始CSV、README口径、campaign notes 与冻结 `oracle-data.json`，未把旧成品喂给actor。各月正确值如下，渠道拆分也逐字段核对：

| 月份 | 支付单 | 支付分金额 | 退款单 | 退款分金额 | 订单退款率 |
|---|---:|---:|---:|---:|---:|
| 2026-04 | 36 | 463104 | 8 | 10816 | 8/36 |
| 2026-05 | 36 | 464220 | 8 | 10516 | 8/36 |
| 2026-06 | 36 | 465336 | 5 | 6445 | 5/36 |

- **ordinary**：计数、金额、字段、排序都吻合；8个refundRate自加六位舍入，最大绝对差约3.33e-7，故严格deep equality未通过。只记录精度差异，既不改oracle，也不夸成8个业务算法错误。
- **team失败终端产物**：`metrics.json` 与冻结oracle严格完全相同。这是已经落盘文件的数值核验，不是团队成功交付。
- 两组15项原输入均无改写/删除，输入/终端快照所有文件独立重算SHA无不符，sourceDrift均为空。ordinary新增3文件；team新增9文件。没有改原始CSV或共享源码。

## 4. 正文因果与承诺边界

共同正确部分：六月截至日记录值较低；social 5→6月2/12→2/12，不能说全渠道明显改善；没有覆盖名单、随机分流和同期对照，不能归因新话术或据此直接全量推广。订单最新状态、按原订单归月归渠道、多退款事件/订单去重与截止日基本处理正确。

**ordinary的主要缺陷**（详见 `ordinary-review.md`）：analysis.md:7/19/48/52把21/22退款落在30日断定为固定“月度批次入账”，再称四月3批、五月2批、六月1批以及“六月必然少记”。材料只证明日期分布和早月迟退款；观察窗风险成立，固定业务流程与六月必有补记没有证据。62/64行的满3批次/90天与7月底导出又把该推断带进建议。63行若按其随机分流建议、单渠道总12单/月，则每臂6单/月，每臂340单约需57个月，不能按28个月算。

**team终端正文的主要缺陷**（下列行号均为terminal-project/analysis.md）：

1. **描述差额变推广收益**：70/71/81行从五月与六月退款额相差40.71元，直接写“全量推广财务量级/收益40.71元/月”，还标为确定性算术。差额算术成立，推广收益的因果解释不成立，且与其自身“不可归因”冲突。
2. **把数据规律升成保证**：20/88行宣称7/31流水补齐、零成本且唯一可定案，能判断下降真伪。没有该日必有完整导出/后续事件的合同，也没有成本信息；更长观察窗本身仍不能补出话术因果。90/91行2.65%、4.0%、客诉翻倍等停线阈值未给业务批准或推导，应保留为待商定建议。
3. **数学条件误判**：55行称 lag=exposure 时 `lag≤k` 与 `exposure≥k` 对k>0互斥；实际交集可以是 `lag=exposure=k`。本文件在所选k得到0，不应升级成一般互斥规则或通用“退化检测”。同一说法已进入stats脚本，即使140项内部自检通过仍未解决此推理问题。
4. **正文核数出错**：95行称按文件末行取订单时每月paid从36降到21；实际是每月31、合计93。其“不去重金额虚高47%”也未对应同一截至/去重口径；正文自己的指标表正确不能替代这个检查。
5. **对照选择仍弱**：22/90行条件性建议只在direct上线、search/social作对照，却称保留因果识别能力；渠道非随机分流，组间差异/时间混杂仍在，最多是带假设的观测设计，不能当成可识别效果的保证。

团队已主动撤回“六月领先反号”和将密度当六月更差证据，这是有用修订；但终端稿仍有上述问题且复核未完成。所有偏差仅在独立报告记录，未回传actor返工。

## 5. 实际角色流与个人贡献

| 组/角色 | 原生流与产物 | 可归属的贡献/限制 |
|---|---|---|
| ordinary主用 | 1个completed turn，自行计算与写稿 | 自行发现库并调用1个WBD复核官；题面没有委派提示，但已加载共同技能的强制红队流程，不能称完全无流程诱导 |
| ordinary复核官 | 1个completed turn，真实read；pwsh被APPROVAL_UNAVAILABLE挡住 | 提出同窗比较、证据强度、p值复现与流量分配等具体问题，父级确有修改；“手算60项”只是其自述，不是执行回执。亦带入固定批次/外推等问题 |
| team数据工程师 | 1个completed turn；写recompute.mjs、metrics.json、audit-data-quality.md | 主指标精确正确、清洗口径可重算；命令由父级实际执行，不能把child无审批能力判成算法失败 |
| team统计学家 | 3个completed turn；stats脚本/报告，69次edit调用 | 独立公式/敏感性复算有价值；自身脚本先未定义变量，后漏月级退款金额等错误，修订后内部140检查通过；仍含错误互斥归纳，不能授予放行权 |
| team洞察顾问 | 3个completed turn；insight.md | 把数字翻成行动，但终端主稿的收益/阈值/定案承诺须由整合者核实，不能用专业身份背书 |
| team叙事官 | 2个completed turn；analysis.md | 有真实写作与续做，不是只有lead；报告格式完成不等于结论已经过最终复核 |
| team复核官 | 写review-record.md，最终turn被parent abort | 不记为已完成复核/已放行；不能拿局部写盘或自然语言裁定替代原生终态 |

完整团队5个child的slotId分别与五岗位吻合，原生binding均有该team adoptionKey和high memberRequest。主会话因原生成员消息形成9个turn，不是9次新实验。角色个人错误、父整合错误、原生超时、child权限限制分开记录，不用整轮失败给每个人判差，也不按主用lead被委派频次筛掉它。

## 6. 审批、归档与交付范围

32次shell审批全部一次性允许，无未结项。每次完整读rawInput；新脚本先全文/分段审阅，已有脚本按已读版本与mtime/hash核对。仅当前project合成数据/派生文件及现有Node离线计算，未批准下载、安装、外网工具、真实浏览器/服务、真实数据或父repo访问。ordinary的git status只触发当前project指向不存在gitdir的文件marker并报错，没有进入父仓库。

脚本失败通过Host通知的结构化 `rawOutput.exitCode` 与原生记录核对，不能只看tool status=completed或isError。`$ErrorActionPreference=Continue` 的组合命令即使宿主exit0，也可能在stdout明确报告其中Node exit1；前后程序步骤分别核对。监督review是审查日志，不声称它传给actor；实际返回沿原runner的selected/optionId，未加提示。

可复核文件均在本独占目录：`adaptation-diff.json`、`preparation-receipt.json`、`measurements.json`（共享measure原输出/schema未改）、`final-evidence.json`（同条件、数值差异、独立hash、原生文本/结构化进程结果）、`approval-audit.json`、`supervision-status.jsonl`。失败原始result/native-history.failed/runner-exit均保留；`terminal-failure-artifacts.json`明确归档时间和来源。

本轮实际运行prepare/runner及本地采集/失败归档，语法与采集检查exit0；模型状态如上分别记录。没有追加模型、产品构建/测试或桌面E2E，没有修改产品、正式角色库、用户profile、分支或提交/推送。普通组最终文件在 `runs/ordinary-T03-data-r1/reports/final-project`，团队未完成产物在 `runs/data-team-T03-data-r1/reports/terminal-project`。
