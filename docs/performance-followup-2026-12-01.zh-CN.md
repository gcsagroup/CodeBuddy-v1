# 刷新、任务步骤与稳定性优化验收（2026-12-01）

已实现并验收本批局部优化。刷新、三任务合计 Token 和任务耗时改善；启动未改善，单任务波动和重复读回尚未完全消除，不能称为全部性能目标完成。

## 改动与依据

真实 Electron CPU 样本显示，历史回放中反复扫描消息和生成完整快照占用显著时间。`ui/desktop/src/acp/adapter/shared.ts` 在现有适配器内维护当前消息位置和 ID 索引，只复制改变的消息；仍隔离每次发布的列表。`messages.ts` 普通消息追加不再替换整个可变源数组；`tools.ts` 复用身份查找；`gooseSessionNotifications.ts` 的插入和身份合并使索引失效并重建。未改协议、持久化、权限、官方执行循环或完成判定。`shared.test.ts` 覆盖长回放、旧快照、身份变更、插入和删除。

`runtime/harness/driver.mjs` 只替换现有 action-guidance：合并独立读取与相关检查，允许同一 fail-fast 命令计算、写入并验证，按需求而非偶然格式验证，复用未失效的通过回执。没有按题目关键词裁决或硬编码答案。该段增加 269 个字符；节省来自较少往返而非宣称提示词变短。

## 桌面前后对照

同一工作区、同数据、同配置，旧候选和新候选分别三轮；计时不与构建、模型或堆分析并行。旧候选包含本批修改前的工作区变更；新候选来自本批源码。不是交错随机试验，顺序和系统缓存仍是变量。单位秒；均值及中位数均保留。2514 条消息、3125 条投影更新、1219 条工具结果，全部内容一致。

| Metric | Before mean / median | After mean / median | Mean change |
|---|---:|---:|---:|
| 启动至历史入口 | 3.803 / 3.800 | 3.850 / 3.829 | +1.2% |
| 首次打开 | 3.809 / 3.437 | 3.102 / 3.299 | -18.6% |
| 再次打开 | 0.707 / 0.735 | 0.578 / 0.574 | -18.2% |
| 完整刷新 | 3.536 / 3.459 | 2.508 / 2.531 | -29.1% |

| Task | Token before → after | Seconds before → after | Requests before → after |
|---|---:|---:|---:|
| json-summary | 27,542 → 30,007 | 11.200 → 16.791 | 5 → 5 |
| code-repair | 91,696 → 36,059 | 34.087 → 17.349 | 12 → 6 |
| media-receipts | 41,985 → 32,665 | 16.479 → 10.534 | 6 → 5 |

## 模型实验与边界

本轮新授权三组共六次全部成功，失败不重跑。原模型 `deepseek-v4.1-flash:1017`，真实 ACP 默认主 Agent，max / 32000；标题请求预算 512。前后工具 schema 一致，离线核对系统仅改 action-guidance。顺序为 B/A、A/B、B/A。原 600 次评测未重跑或覆盖。合计 161223 → 98731 Token（-38.8%），61.767 → 44.674 秒（-27.7%），含标题请求 23 → 16（主请求 20 → 13）。缓存 Token 是 input 子集，不重复累加，也不是费用估算。

JSON 汇总退化：27542 → 30007 Token（+9.0%），11.200 → 16.791 秒（+49.9%）。新样本增加输出文件存在性检查，计算/写入/断言合并，仍为三次工具调用，输出 Token 1250 → 2193，缓存命中不同。不能把网络/模型变动归因于代码，也不能宣称普遍减少了时间。

代码修复旧样本包含无关数据读取、两次求和验证和最终读回；新样本请求减半，但仍有 Node 版本预查和 proof 字节额外读回。媒体文字回执样本少一次预计算步骤。重复验证没有被硬禁用，指引也不能保证模型每次遵循。本轮预算已用尽，没有继续消费。

## 稳定性与验收

- 当前源码 UI 13 文件 / 279 测试通过；最初聚焦 122 项为重叠子集，不累加。类型检查第一次失败（可空 ID、闭包收窄、测试使用不支持的 at），修复后退出 0。ESLint 退出 0。
- runtime driver/discovery 39 项通过。原生大历史释放 120 轮，5 项回归通过，GC 后第20轮 68841248 B、第120轮 68173640 B；仅保留一个故意不释放的控制 Agent。
- 实际新 Electron 完成 60 次重开 + 20 次完整刷新。GC 后第20轮 56994040 B、第80轮 59693000 B、空闲后 59852292 B；增长约2.86 MB，不能写成零泄漏。最终一个 document，已识别 IPC 通道各1个监听器，无增长。
- 目录失效/重试、删除/刷新/磁盘一致性通过；9个场景持久化投影逐项核对，工作区文件未删除。
- 构建、Harness 分发验证通过。封装首次被执行环境切换中断，按 README 同暂存产物 make-only 接续成功，退出0；不是源码构建失败。
- 所有隔离验收窗口已关闭。脚本窗口关闭后仍有进程时按所属 PID 清理，不代表自然优雅退出验证。多日持续运行、全任务分布、macOS 和真实模型长任务未验收。

## 源码、产物与复现

目录 D:\CodeBuddy-v1，main，revision 77db4b63cb9bdef191d3ba9bb60142bf36373adb，含已有 dirty 改动。未提交、推送、安装或发布；其他改动保留。本批仅修改上列5个产品文件及 shared.test.ts。此前运行的安装版不含本次优化，不能用它验收新候选。

证据目录 `.local/performance-followup-20261201/`：`comparison.json` 保留每轮；`live/` 保留六任务请求/回执；`authorization/` 一次性账本防重复；`final-receipt.json` 核对27源码文件和9场景；`heap-final-receipt.json`、`native-soak.json` 为稳定性证据。早期与类型检查重叠的 before-1/2/3 以及 CPU 采样仅诊断，不纳入正式 clean-before/after 计时。六轮离线回放 219–408 ms → 37–93 ms，不等于产品刷新时间。

Source digest: `3c0d9c1c2df6bffd471e6c87643780a1631a18974ed0570617849aaf9d7a6f3a`

App ASAR SHA256: `1b3fd75b851d6b24a0c2a45901318d91043a1fa2cfec12cbde77fc05066078c8`

Installer SHA256: `dce952cfc01acf61e1f58fc7e4fb402b25ef06a95d2035b1721d7ce78f1a7a9d`

[Candidate installer](../ui/desktop/out/make/inno.windows/x64/build-Jc4GLK/CodeBuddy-Setup.exe) · [Evidence](../.local/performance-followup-20261201/comparison.json)

```powershell
# Node 24.20.0; cwd D:\CodeBuddy-v1
node scripts/build-harness-windows.cjs --installer=inno
node scripts/build-harness-windows.cjs target/harness-package-1796107298312/harness-distribution --installer=inno --make-only
node --test runtime/harness/test/driver.test.mjs runtime/harness/test/tool-discovery.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
# cwd ui/desktop
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/messageUsage.test.ts src/acp/__tests__/gooseSessionNotifications.test.ts src/acp/__tests__/chatNotifications.test.ts src/acp/__tests__/chatSessionController.test.ts src/acp/__tests__/createWebSocketStream.test.ts src/acp/__tests__/sessions.loadConcurrency.test.ts
node ../node_modules/eslint/bin/eslint.js src/acp/adapter/shared.ts src/acp/adapter/shared.test.ts src/acp/adapter/messages.ts src/acp/adapter/tools.ts src/acp/adapter/gooseSessionNotifications.ts --max-warnings 0
```

Local acceptance: `desktop.cjs clean-after-{1,2,3} normal 0 1 none after`; `desktop.cjs soak normal 80 1 heap after keep refresh`; `run-models.ps1` (six one-shot tasks; do not rerun); `summarize.py`; `finalize.mjs`. All completed exit 0.
