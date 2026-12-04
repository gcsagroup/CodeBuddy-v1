# 长气泡展开/收起闪动：定位与局部修复

2026-12-04；工作区 `C:/Users/admin/Documents/ChatGPT/codebuddy-v1`；分支 `codex/custom-agent-teams-20261130`；基线 `4f42f0d10e240af53d8f149f7eef1fa91872a7b1`，包含已有未提交改动。本记录只覆盖长气泡与 ScrollArea，不覆盖本批状态栏、权限修复。

## 确认的原因与边界

用户原录屏由上级 Agent 保存到同目录上层的 `取证与待修改方案.md` 和 `frames/`：连续切换展开、收起时存在整片白的画面。此视频能证明症状，不能单凭视频确认哪一层造成。

用真实 `MessageTextPreview`、`ScrollArea`、项目 `main.css` 和窄容器搭建离线浏览器夹具。原实现点击时记录按钮位置；高度过渡开始后，ResizeObserver 仍把纠偏排到下一次 requestAnimationFrame，移动的按钮与滚动修正会错开一帧。原实现该夹具采样得到约 544px 的偏移（首次 RAF 采样约 550px）；不是仅凭静态代码推断。

修复复用 ScrollArea 现有 disclosure anchor：点击即开始当前帧纠偏，后续 ResizeObserver 与此循环合流，连续两帧自然内容高度不动便停止。滚轮、导航清除锚点的原规则保留；关闭自动滚动或卸载时取消帧任务。没有第二套布局锚点协议，没有用整片内容淡出来掩盖问题。

| Before | After | Why |
| --- | --- | --- |
| 高度先变化，RO 下一帧再修正滚动 | 点击时启动锚定帧，动画期间同步修正 | 保持底部展开/收起控件在用户点击位置 |
| 单次观察到约 544px 偏移 | 四次切换最大偏移分别 0.4375、0.484375、0.46875、0.421875px | 避免动画期间视野跳出内容 |
| 已有 280ms 高度过渡与 reduced motion | 保留原过渡与全局 reduced-motion 规则 | 无需增加动画幅度或改变正文语义 |

`MessageTextPreview.tsx` 和 `disclosure.css` 本轮没有改动；复制、重发、可访问文本、传给模型的原文均保持原有路径。本修复只修已复现的布局时序原因，不声称已排除所有 Electron/GPU 白屏原因。

参考依据：[ResizeObserver](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver)、[requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)、[ResizeObserver 的布局与绘制时机](https://web.dev/articles/resize-observer)。浏览器夹具的观察器在组件观察器之后登记，记录布局回执时的位置；记录不是视频帧像素，也不代替真实桌面验收。

## 实际改动

- `ui/desktop/src/components/ui/scroll-area.tsx`：增加短暂 disclosure 帧循环与取消逻辑。
- `ui/desktop/src/components/ui/scroll-area.test.tsx`：回归点击后的当前帧补偿、反向切换和不遗留空转帧。
- `ui/desktop/tests/browser-fixtures/message-preview.html`、`message-preview.tsx`：真实组件离线窄屏夹具。
- `ui/desktop/tests/e2e/scroll-area.browser.spec.ts`：鼠标四连切换、键盘 Enter/Space、50ms 后反向切换、焦点保持、减少动态效果、无 pageerror。

## 验证

均在当前工作区 `ui/desktop` 中，使用已授权的现有本地工具，无依赖安装，无全局配置修改，无产品重启。

```powershell
& 'C:\Program Files\nodejs\node.exe' ..\node_modules\vitest\vitest.mjs run --maxWorkers=1 src/components/ui/scroll-area.test.tsx src/components/UserMessage.test.tsx
```

退出 0；2 文件、25 项通过（23.18s）。包含当前帧回归，以及现有自动跟随/阅读锚定/用户气泡断言。

```powershell
& 'C:\Program Files\nodejs\node.exe' ..\node_modules\@playwright\test\cli.js test tests/e2e/scroll-area.browser.spec.ts --grep 'long user message' --reporter=line
```

最后一轮退出 0；3 项通过（26.1s）。真实 Edge headless，真实 CSS；每次鼠标切换记录 20 个位置样本、16 个不同高度，四次最大偏移均小于 0.5px，未收到 pageerror。原始采样保存在本目录的 `message-preview-frames-{0..3}.json`。

减少动态效果最初断言硬编码为 `0s` 导致 1 项失败；查明现有 `main.css` 有 `0.01ms !important` 的全局规则。所有行为断言均已通过，该断言改为可感知近零时长（不大于 1ms），未改产品 CSS。

旧的通用 `scroll-area.html` 夹具导入了已经不存在的 `showExtensionLoadResults`，Vite 预扫描有警告。本次使用独立夹具能正常运行；没有修无关 Toast，也没有声称旧夹具全套通过。

`git diff --check`：退出 0。

生产文件 SHA-256：`28E77F9B9BA33C080555CAE7D2E6A5379AE31CCAAC01662AD5AC98B426575DB4`。

## 尚未验证与交付状态

以上是离线真实浏览器组件回归，不是完整 CBD 真实窗口验收。真实桌面由上级 Agent 统一操作；本子任务没有接管用户窗口、重启、提交或推送。既有 dirty 文件保留。此本地报告与夹具采样不默认提交。
