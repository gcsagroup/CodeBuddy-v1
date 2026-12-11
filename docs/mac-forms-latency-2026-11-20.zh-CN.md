# Mac 表单轮次等待复测（2026-11-20）

本批已修复工具发现时序和标题生成尾部等待，补齐分段计时。18 轮真实填写准确率通过，接管、失去焦点和回执断线保护通过；**整体性能目标未完全通过**：平均耗时下降，但中位耗时、模型调用总数和总输入 token 没有改善。不能交付为“全面提速完成”。

## 源码与交付身份

- Windows：`D:\CodeBuddy-v1`，`main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`，含既有未提交改动。本批未创建分支、提交或推送。
- Mac：`/Users/erjinyi/Desktop/work/CodeBuddy-v1`，Git HEAD `732113504de3601ab087a609ce20827b814db2c2`。先将本批 Windows 基线的 137 个变更/新增文件同步至既有 Mac 工作区，再部署本批 9 个文件；保留 Mac 专属文件与同步前备份。不能用 Mac Git HEAD 单独代表运行源码。
- 当前 Mac runtime PID `46586`，启动 `2026-11-19T16:09:11.350Z`。运行及磁盘源码 hash 均为 `ef555f0135a8858e86c87482bacc14681a887a8c4b998015b56ca963982e1ce0`，`restartRequired=false`。9 个候选文件与 Windows 原始字节 hash 一致。
- 原生 helper hash `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`，本批未改动 Swift、Go 或原生输入。沿用官方 `start-preview.sh` 启动入口；这是开发预览，不是新 DMG 或发布包。

## 定位与修改

旧中文慢轮 `820b5654-d559-4f2e-a45a-a3ed55ebb542`：ACP 48.827 秒，Harness 38.655 秒；准备 5.718 秒，标题生成还占用任务后的尾部。一个模型请求发送前花 5.465 秒，另一个发送后等响应约 8.683 秒；无重试，响应为 200。证据不支持“中文或本地 FORMS 推理本身导致这些秒级等待”。

本批中文基线首轮 72.846 秒中，一个请求发送后等响应约 27.6 秒。首次窗口观察只返回 Safari 工具栏，因此随后识图有实际必要。不能为了数字好看删除该识图回退。

轮次外等待包括 Provider 准备、ACP/会话准备和标题尾部，不等于本地 FORMS 时间。当前一轮准备 4.315 秒，对应能力缓存刷新；其余候选轮的轮次外等待约 0.33–0.68 秒。保留能力探测、缓存有效期、模型与思考强度，没有通过跳过校验提速。

实际修改的 9 个文件：

| 文件 | 本批差异 |
| --- | --- |
| `runtime/harness/tool-discovery.mjs` | 模型已选 computer-use skill 后，在可等待的 post-execute 阶段等当前授权范围内的 MCP 就绪；让下一次模型请求能拿到入口 schema，避免仅靠同步观察回调造成发现竞态。保留权限、会话范围和取消信号。 |
| `runtime/harness/test/computer-skill.test.mjs` | 慢后台初始化、前台初始化及连接期间取消回归。 |
| `runtime/session-titles.mjs` | 工具轮尚无正文时，可按已知用户主题提前提出标题；仍只在轮次结算发布，不覆盖手工改名。 |
| `runtime/harness/driver.mjs` | 支持内部 topicOnly 标题请求；保留旧无正文降级、原模型路线和预算。 |
| `runtime/tests/session-titles.test.mjs` | 验证仅提案一次、结算前不发布、取消与改名边界。 |
| `runtime/tests/conversation-editing.test.mjs` | 验证主题标题的实际辅助模型请求与旧兼容行为。 |
| `runtime/providers.mjs` | 凭据/能力元数据准备耗时与缓存命中诊断，不记录凭据。 |
| `runtime/harness/transport-observation.mjs` | 根据实际 Undici socket 记录连接新建/复用，与模型请求关联；不改重试或网络配置。 |
| `runtime/harness/test/transport-observation.test.mjs` | 真实 HTTP 连接复用及日志不泄露凭据回归。 |

这些文件含既有其他工作，不能将整个 Git diff 都归于本批。诊断依据使用 [Undici 官方诊断通道](https://undici.nodejs.org/api/DiagnosticsChannel)。

## 同条件结果

同一 Mac、Safari 测试表、模型 `deepseek-v4.1-flash`、`high`。三种固定提示词：中文标准、英文、中文口语，每种基线与候选各 3 轮。每轮初值相同：公司/工作邮箱为空、账单邮箱及备注为已知旧值、提交计数 0。18 轮均从运行中的 CodeBuddy ACP 发起实际原生操作，并在 RustDesk 中核对；这不等同于 18 次手工输入聊天框。

| 指标（每组 9 轮） | 基线 | 候选 |
| --- | ---: | ---: |
| ACP 整轮平均 | 31.030 s | 25.141 s |
| ACP 整轮中位数 | 25.398 s | 26.792 s |
| 轮次外等待平均 | 1.593 s | 0.943 s |
| 轮次外等待中位数 | 0.740 s | 0.444 s |
| 总输入 token（含 cache read） | 872,343 | 890,459 |
| 输出 token | 13,223 | 14,954 |
| 任务模型请求数 | 63 | 63 |
| 工具调用数 | 59 | 61 |

平均整轮下降约 19%，但中位数增加约 5.5%；总输入增加约 2.1%，输出增加约 13.1%。基线极慢请求影响平均值，样本不能证明普遍提速。候选 9 轮标题尾部均为 0；基线一轮为 2.199 秒。标题辅助调用未计入上表任务请求/token，逐轮标题用量另列在证据中。

18 轮全部公司、工作邮箱 2/2 填对；账单邮箱和备注逐字保留；全程提交数 0；两次写入均使用已批准的单字段 `focus=true`。每轮有真实 FORMS 回执，但它不代表每项推荐都是 fill。英文目标 `Work email` 仍可能需要再次投影为 `Email`；中文本身也需要先观察再映射。这些实际往返没有被隐藏。

## 保护复验

| 场景 | 实际结果 |
| --- | --- |
| 两栏均标“邮箱” | 只改公司；两个邮箱旧值均保留，模型指出无法区分。 |
| 聚焦时弹窗抢走控件 | 写入拒绝；公司/邮箱均未改，后续只读观察，不重放。测试结束后人工取消弹窗。 |
| 写入公司后、回执前终止原生 worker | 页面已写入公司，宿主返回 DESKTOP_STOPPED，后续不再操作。明确恢复后重新观察，只补邮箱，无公司重放。 |
| Mac CodeBuddy 可见对话中的物理 Esc | 本轮停止且未再输入；同一对话明确恢复，先观察、取消旧弹窗，仅补邮箱。账单邮箱、备注、参考代码保留，提交 0。 |

Esc 与恢复是从 **Mac CodeBuddy 可见聊天框** 发起的完整流程，会话 `38c3dd94-13e0-4c77-a24a-0d9740f72b1e`。恢复的第一次观察因未声明 `window_title` 被拒绝，随后 list_apps/重新观察成功。这是保护生效但仍有额外往返，不能算无瑕疵性能通过。该测试模拟原生执行器断线，不代表已覆盖所有 Wi-Fi、RustDesk、系统休眠断线。

## 实际验证命令

Windows 使用已有 Node 24.20.0，以下 `node --test` 组均退出 0：

```text
runtime/tests/session-titles.test.mjs runtime/tests/conversation-editing.test.mjs                       18/18
runtime/harness/test/computer-skill.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/mcp-background-startup.test.mjs 29/29
runtime/harness/test/computer-skill.test.mjs runtime/harness/test/transport-observation.test.mjs runtime/tests/providers.test.mjs 54/54
runtime/tests/desktop-coordinator.test.mjs                                                           31/31
```

Mac 使用已有 Node 24.21.0：

```sh
.preview-evidence/node24/node-v24.21.0-darwin-arm64/bin/node --test runtime/tests/session-titles.test.mjs runtime/tests/conversation-editing.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/transport-observation.test.mjs runtime/tests/desktop-coordinator.test.mjs
```

57/57，退出 0。各组有重叠，不相加当作独立用例数。`verify.py --final` 验证 18 轮，`verify-safety.py` 验证四组保护，`package-evidence.py` 验证 9 文件身份，均退出 0。相关文件 `git diff --check` 通过。未重跑 Rust、Preview PDF 全套或打包 DMG；此前六项报告不能当成本批全部重测。

## 证据与未完成目标

两机证据目录均为 `.local/mac-forms-latency3-20261119`。Windows `delivery/` 保存本批 24 个轮次的会话切片、事件、指标、身份和保护断言，压缩包为 `acceptance-evidence.tgz`；`verified.json` 含 18 轮明细与标题用量。夹具和原始记录保留为本地文件，不提交。

实现和相关自动化检查通过；18 轮填写与四组保护通过。**持续降低整轮中位数、模型请求和总 token 尚未达标。** 待解决项是能力元数据刷新等待、FORMS 英文词汇投影的额外观察，以及恢复首个调用的窗口声明遗漏。没有通过降低思考强度、取消中文映射、猜字段或弱化接管保护去换性能数字。
