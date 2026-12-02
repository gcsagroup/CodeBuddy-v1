# 历史加载性能优化与验收（2026-12-01）

本轮修复已落在当前工作区，真实开发桌面中历史刷新和重新打开的中位数下降。**不代表启动、模型任务耗时及 Token 已全部达标，也不代表已安装版本已更新。**

## 源码与改动

- 工作区 `D:\CodeBuddy-v1`，分支 `main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，存在大量既有未提交改动。未创建分支、提交、推送、安装依赖或替换安装版。
- `ui/desktop/src/components/ElicitationDock.tsx`：没有待回答问题时直接复用不可变历史数组。此前即使消息未变化，也重新生成数组，令下游重新计算和渲染。
- `ui/desktop/src/components/ProgressiveMessageList.tsx`：使用 React memo；消息、会话、权限、流式状态及上下文变化仍更新。
- `ui/desktop/src/components/BaseChat.tsx`：稳定传入列表的会话对象、用户消息判断和追加消息回调；历史 DOM 提交回调不再因就绪标记变化而重建。活动会话、加载状态和会话身份检查保留。
- 事实 owner 和持久化规则不变；没有裁剪历史内容，没有新增全局历史缓存，没有改模型提示词或官方 Harness。

## 真实桌面对比

通过 README 的开发入口 `scripts/start-harness-preview.cjs` 启动当前工作区，使用独立 profile。固定回放夹具为 2514 条消息、3125 条原始更新，约 19 MB。模型地址为本地不可用地址，未提交模型任务。开发版绝对耗时不能与上轮正式包直接比较。

同一桌面进程中按 before / after / after / before / before / after 交替切换**本轮三个文件**；每次重新加载，试验后校验并恢复候选源码。原有 dirty 改动均保留。没有开启 DevTools Network 事件采集。机器同时存在其他项目活动，样本仅各三次，不承诺统计显著性。

| 项目 | 修改前各轮（ms） | 修改后各轮（ms） | 中位数变化 |
| --- | --- | --- | --- |
| 刷新至历史可见及可输入 | 5005 / 5078 / 4388 | 4170 / 4903 / 3947 | 5005 → 4170，降低 16.7% |
| 缓存会话重新打开 | 2179 / 1304 / 1875 | 1135 / 2788 / 1123 | 1875 → 1135，降低 39.5% |

修改后最慢重新打开仍为 2788 ms，慢于修改前最慢样本。波动尚未解决。六轮末尾滚动距离均为 0；真实桌面完成历史打开、重新打开、刷新、定位早期消息、打开/关闭搜索，未记录 pageerror。截图和完整逐轮数据在 `.local/performance-replay-20261201/preview-comparison-final.json`、`preview-acceptance.png`。

## 未采用的试验

- 标准 WebSocket 压缩：相同正式包的受控 runtime 覆盖试验中，未压缩刷新 2255 / 2231 ms，压缩 2325 / 2437 ms，没有收益，未落入产品源码。包内 `runtime/server.mjs` 已恢复，SHA256 与工作区相同。
- 仅为列表增加 memo 而未修复历史数组身份时，对比未显示可靠收益；最终候选包含数组复用。初次导航验收误用了翻译标签，脚本超时；修正定位器后重做验收，没有当成产品缺陷。
- CPU 采样中 React 路径累计约 620 ms；这不是整个加载过程的根因证明。19 MB 中 rawOutput 占约 11.9 MB，因完整工具回执合同保留，没有直接丢弃字段。

## 验证

所有 Node 命令使用已有 Node 24.20.0。cwd 为 `ui/desktop`（桌面检查）或仓库根目录（本地验收脚本）。

| 命令 | 退出码 / 结果 |
| --- | --- |
| `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx src/components/useOrderedToolPresentation.test.tsx` | 1；144 通过，百张卡片用例超过原 15 秒限制 |
| 同一测试入口，`src/components/ProgressiveMessageList.test.tsx -t 'shows a hundred action labels'` | 0；1 通过，用例约 13.92 秒，未提高超时 |
| 同一测试入口，`src/components/BaseChat.readonly.test.tsx src/components/ElicitationDock.test.tsx` | 0；最终数组复用版本 28 通过 |
| `node .local/performance-replay-20261201/preview-accept-final.cjs` | 0；真实桌面六轮及导航/搜索验收通过 |

`node ../node_modules/typescript/bin/tsc --noEmit` 退出码 0；`node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ElicitationDock.tsx --max-warnings 0` 退出码 0；本轮三个源码文件的 `git diff --check` 退出码 0。循环验收结果见下方补充。首次超时仍保留，不据单次复跑推断环境为唯一原因。现有自动回归复用，未为简单 memo 机械增加测试。

## 范围与剩余工作

本轮没有新的启动或真实模型前后样本。既有模型额度已用完；没有重跑旧评测或额外消费额度。Token、重复验证、模型耗时和冷启动仍未全部解决。PowerShell 每次执行前存在编码版本探测，但涉及沙箱和启动编码，未用不可靠缓存直接绕过。

当前交付是已验收的工作区源码和开发入口构建；正式安装包未重建、未替换。循环验收不等于多日运行零泄漏，旧版稳定性结果不冒充当前版本新测。测试窗口/后端正常退出，证据保留在 `.local`，不纳入提交。

## 候选文件 SHA256

- `BaseChat.tsx`: `819626efd2468b44661cbdec1bf352b4f8f109027173b6cc56a6deeb07db47e6`
- `ProgressiveMessageList.tsx`: `7752ace92f1a1d2c43008b8ed4395cda57a7a281bcfa13d0ce09e8def797b33d`
- `ElicitationDock.tsx`: `7cc9a5017638ec623842675b98deb7b63b6241f637655d2799598f7775381f64`

## 最终循环验收补充

`node .local/performance-replay-20261201/preview-stability-accept.cjs` 退出码 0；30 次重新打开及 10 次刷新全部通过，所有末尾距离为 0，pageerror 为 0。第 20／40 次刷新回收后 JS 堆为 91.31／92.12 MB，DOM 节点均为 1481、监听器均为 625。第 10／30 次重新打开的 JS 堆为 90.09／90.26 MB，监听器为 636／640。没有据此宣称零泄漏；循环包含刷新，不能替代连续多日或不刷新长任务验证。

循环中最慢刷新为 **10350 ms**。长尾卡顿仍存在；此压力循环及开发版耗时不与正式包冷启动混为一谈。原始数据：`.local/performance-replay-20261201/preview-stability-results.json`。两次开发启动收据均为 `stopped`，桌面退出码均为 0，候选三个文件与对比记录的 SHA256 一致。
