# 历史渲染与开发版内存优化验收（2026-12-01）

本轮实现了历史首屏、缓存会话重新打开及开发版性能记录回收优化。**启动、真实模型任务耗时与 Token 本轮未重新测量，不宣称全部达标。已安装应用未更新。**

## 来源与实际修改

工作区 `D:\CodeBuddy-v1`，分支 `main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`。开始时有 167 条 dirty 状态记录，保留其他修改。未创建分支、提交、推送、安装依赖或替换安装版。

- `ui/desktop/src/components/BaseChat.tsx`：沿用既有历史窗口，将首屏目标从 40 条改为 12 条，边界回退到完整轮次；保留遮罩下定位，移除揭示后的重复滚动布局。
- `ui/desktop/src/components/ProgressiveMessageList.tsx`：完成通知和导航回调由外层消费，正文使用 memo；实际消息、权限、流式状态及 context 变化仍更新。
- 同文件：原 DEV 性能记录清理只在消息长度变化且整除 20 时触发，固定历史反复打开会漏清理。现在按列表提交检查 10,000 条 measure 缓冲阈值；下一次提交前可能短暂超过阈值。仅开发版生效，不删除历史、工具回执或模型上下文。
- `ui/desktop/src/components/ProgressiveMessageList.test.tsx`：覆盖回调切换不重建正文、消息仍更新、12/40 条窗口向前加载、固定历史激活时清理性能记录及非 DEV 不清理。

Harness、权限合同、持久化及事实 owner 未改变。CPU 采样中旧正文路径累计约 197 ms，首次 memo/滚动候选约 155 ms；不能据此解释全部加载延迟。

## 真实桌面对照

使用当前 worktree 的官方 `scripts/start-harness-preview.cjs` 开发入口、隔离 profile，回放 2514 条消息/3125 条更新，约 19 MB；另有 60 条消息的短问答夹具。模型指向本地不可用地址，没有模型调用。这不是正式包冷启动验收。

在同一桌面进程中交替 before/after/after/before/before/after，仅切换本轮两个产品文件，之后恢复候选。基线已包含上一轮优化。以下对照发生在新增 DEV 缓冲清理之前：

| 指标 | 修改前各轮 ms | UI 候选各轮 ms | 中位数变化 |
| --- | --- | --- | --- |
| 刷新至历史和输入框可用 | 9151 / 6178 / 5266 | 4099 / 4047 / 6295 | 6178 → 4099，减少 33.6% |
| 从历史页重新打开缓存会话 | 2098 / 2258 / 2254 | 787 / 1108 / 1846 | 2254 → 1108，减少 50.8% |

加入 DEV 清理后，最终源码三次独立复测（刷新/重新打开，ms）：**5570/1459、5324/1336、5143/1414**。它们不是新的交替对照，不能与旧样本拼接计算最终提升比例。刷新仍有数秒延迟和波动。机器存在其他项目活动，各三次不保证统计显著性。

本长历史夹具首屏轮次锚点从 16 降到 12，不代表最多只能查看 12 条历史。六轮末尾距离均小于 4 px。

交替计时在 `controlled-failure.json`：六轮计时完成，但后续短历史 5 秒等待超时，稍后确认内容正常出现，因此整份运行不是 E2E PASS。此前脚本还使用了不存在的定位属性、误计隐藏缓存会话的 loading；均已修正。另一次与类型检查重叠的 `final-failure.json` 计时未用于上表。初次仅 memo/去重滚动候选刷新中位数 4716 → 5138 ms，未当作收益。

## 内存与稳定性

DEV 清理修复前，60 次连续重开、不刷新并强制 GC，原生堆 7.68 → 21.77 → 33.97 → 45.80 MB，空闲 15 秒后仍 45.49 MB；JS 堆约 92–94 MB，监听器 601 → 732。后续导航/搜索曾累计约 31.8 万条 performance measure。

修复后同样连续 60 次及空闲回收：

| 次数 | JS 堆 MB | 原生堆 MB | DOM 节点 | 监听器 | measure 条数 |
| --- | --- | --- | --- | --- | --- |
| 0 | 92.95 | 8.88 | 855 | 597 | 10357 |
| 20 | 94.35 | 9.35 | 855 | 597 | 11238 |
| 40 | 93.45 | 8.43 | 852 | 593 | 10436 |
| 60 | 95.29 | 9.19 | 852 | 599 | 10858 |
| 空闲 15 秒 | 95.55 | 8.34 | 853 | 597 | 未单独采样 |

原生堆指 Chromium `embedderHeapUsedSize`，不是整个进程 RSS。结果支持该开发记录累积已受控，不能保证多日运行、所有长任务零泄漏。完整历史搜索仍会展开更多内容。

## 测试与交付

已有 Node 24.20.0；桌面检查 cwd `ui/desktop`：

| 命令 | 退出码 / 结果 |
| --- | --- |
| `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx` | 0；最终 134 测试通过 |
| `node ../node_modules/typescript/bin/tsc --noEmit` | 0 |
| `node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ProgressiveMessageList.test.tsx --max-warnings 0` | 0 |

首轮 132 测试中 2 个失败：错误移除了遮罩下定位，以及测试重建 Intl provider 导致合法 context 更新。已保留遮罩下定位、改用稳定 provider 下状态切换，未放宽滚动断言。最终四套 134 用例通过。

证据目录 `.local/performance-render-20261201/`，保留、不纳入提交。本轮仅前端变化，不跑 Rust，没有新增模型消费或重跑旧 600 次评测。交付为工作区源码和开发入口验收，不是安装包。

最终仓库 cwd 执行 `node .local/performance-render-20261201/accept-delivery.cjs`，退出码 **0**。真实 Electron 完成三次刷新/重开、60 次不刷新重开、长历史定位和搜索打开/关闭；短历史首屏 6 轮，上滚到 30 轮，第一条问题可见、第一条答复搜索有匹配。pageerror 为 0，模型调用为 false。最终记录为 `delivery-results.json`、`delivery-retention.json`、`short-acceptance.json`；两份产品源码哈希与验收记录一致。

相关 `git diff --check` 退出码 0。两次预览的启动收据均为 `stopped`、桌面退出码 0，测试窗口与后端正常关闭。收据 `repoRoot` 为本工作区，runtime 来源哈希为 `c21868b4b308a7dbcda24d5215ed64b7222b7d3975a4e1ba1d4f043e532b46a1`；本轮未修改 runtime。

## 最终候选 SHA256

- `BaseChat.tsx`: `d797d3211c8318258feaeb6ecb463ed04319aca04a170b5fa6958022b3f7eb27`
- `ProgressiveMessageList.tsx`: `893f2a3a77c4ae71644f6fca87607c0e25df05202a1d5c99b10bddbc1864a259`
- `ProgressiveMessageList.test.tsx`: `46558acde7ccc3a85c874114d7447b364df2e224672c5a4998ec454a3e8041a2`
