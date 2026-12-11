# 性能优化与验收记录

工作区 D:\CodeBuddy-v1；main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，加原有及本轮未提交改动。没有创建分支、提交、推送、安装依赖或重跑历史模型尝试。本记录是阶段交付，不是全部性能问题已解决。

## 会话加载

runtime/compat.mjs：历史图片附件从逐条等待改为最多同时准备四条记录；重复内容仍去重，全部准备后重新取得最新历史快照并同步有序回放，无图片时不新增异步间隙。未改持久化、权限或完成语义。多图片记录内部仍沿用既有并行处理。

ui/desktop/src/acp/adapter/shared.ts：复用弱引用的消息快照索引，避免每条通知重新构造整张 Map；已更改消息仍复制，未知变更仍全量复制，旧快照保持隔离。不裁剪消息或工具结果。新增对应 shared.test.ts 和 runtime/tests/history-image-loading.test.mjs。

固定 2500 条消息、1500 次更新、7 轮微基准，中位时间 298.45ms → 129.60ms。该数字只代表快照发布环节，不能等同于应用总体加速。

真实 Electron 使用同一现有 checkout 的标准 start-preview.ps1 链路与隔离 profile，复用原有正常可写历史夹具。两轮各 2514 条消息、1219 条工具结果，首次打开、重开、刷新摘要一致，不调用原用户模型或历史工具。

| 场景 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 首次 load_start 至 visible_commit | 7413ms | 6052ms |
| 热重开 | 336ms | 667ms |
| 刷新重连 | 5947ms | 5092ms |
| 首次历史通知处理累计 | 546ms | 402ms |

单轮对照，存在机器与调度波动，热重开未改善；不保证稳定百分比。图片并行收益由独立回归证明并行与保序，不能归因到主要由文本组成的长会话数据。原客户跨版本原生执行日志不在该夹具内，只验证可读历史及新建的原生权限状态。

## 启动检查

本次源码预览日志：profile/imports 1462ms、源码身份准备累计 1695ms、兼容服务就绪累计 2579ms。开发启动还包含 SDK/语言资源编译及 Electron Forge。单独语言编译约 807ms，尚不是已确认的主要瓶颈，未增加缓存机制。没有将开发启动耗时当作安装版冷启动；已向用户询问慢的是哪个入口。启动性能尚未完成优化或安装版验收。

## 任务耗时与 Token 检查

上轮 shell 缺 description 的展示缺省修复与本轮回归保留，减少这一类拒绝重试；未删技能、历史或权限检查。当前没有新的真实模型前后对照，不报告节省 Token 或任务耗时百分比。未改规划器、压缩和模型预算。任务完成慢还需具体当前任务轨迹；先前评测黑洞等待仅能解释已证实案例，不能解释全部延迟。四组视觉对齐、网络参考隔离及超时候选恢复仍未验收。

## 测试检查

使用已有 Node 24.20.0（WinGet 安装），没有安装工具。

- 后端：node --test runtime/tests/acp-contract.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/history-list-latency.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/harness-server-startup.test.mjs runtime/tests/tool-error-diagnostics.test.mjs runtime/tests/shell-description.test.mjs；退出 0，44/44。
- ui/desktop：node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter/shared.test.ts src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/chatSessionController.test.ts；退出 0，173/173。
- ui/desktop：node ../node_modules/typescript/bin/tsc --noEmit；退出 0。
- node ui/node_modules/@playwright/test/cli.js test --config .local/customer-history-20261130/normal.config.cjs --output .local/performance-20261130/desktop-after；退出 0，2/2。基线目录缺失场景仅最后截图等待字体超时，业务断言已通过；最终重跑全部通过。实际查看正常恢复截图。包含目录缺失、重试不执行旧任务的验收。
- 定向 git diff --check 通过（CRLF 转换提示不属于错误）。不是整个仓库全部平台测试通过。

证据目录 .local/performance-20261130：backend-final.log、frontend.log、typecheck.log、desktop-baseline.log、desktop-after.log、comparison.json、adapter-before.json、adapter-after.json。隔离 Electron/后端由原测试 fixture 关闭；保留证据及验收 profile 供追溯，未关闭用户 CustomBot 进程。仅本地源码改动，未生成安装包或部署到已安装版。
