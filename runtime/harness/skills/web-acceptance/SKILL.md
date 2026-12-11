# 网页交付验收

用于开发网页后的真实交互验收。先读取用户需求与现有测试配置，确定主流程和与本次改动相关的边界。逐项记录可观察的预期结果、操作和实际结果。用户已经授权验收时直接进行，否则遵循浏览器工具的现有确认机制。

复用 browser_control 的当前页面和操作回执。一个交互已给出充分证据时即可结束该项。仅对失败、修改后的行为或证据缺口重复测试。所有约定事项有结果后立即交付，清楚列出未通过或未覆盖项。不要为收尾另起无关探索任务。

表单检查输入、提交与重复提交；中文输入法检查选词回车；弹窗检查键盘打开、Esc、焦点归位；响应式检查用户目标宽度的溢出与主要按钮。按实际需求选择，避免机械全跑。

需要可重复回归或操作追踪时复用项目现有 Playwright 测试。优先 locator、角色与标签，等待可观察状态，失败保留 trace。无障碍扫描使用项目已安装的 axe-core 或 @axe-core/playwright，检查实际页面状态；自动扫描结果不能证明完整无障碍合规。缺少依赖时明确说明，按现有安装授权处理。文档 https://playwright.dev/docs/accessibility-testing 与 https://playwright.dev/docs/trace-viewer 。

繁體：依需求選取必要的真實互動，保留操作結果，證據充分後交付。
English: Validate requested interactions with fresh browser evidence. Reuse existing Playwright tests and capture traces for failures. Stop after the agreed checks have outcomes.

已内置 web_audit，可检查用户授权的工作区 HTML 初始页面的 axe 无障碍问题和指定宽度的溢出。使用 path、width 参数。必须在获准浏览器验收后调用，不能把初始状态扫描视为交互流程已通过。


## Browser lifecycle / 浏览器回收

复用一个测试专用 browser，每个用例独立 context。使用 Playwright Test 时直接使用它的 page fixture；使用 node:test 时可复制同目录 `test-page.mjs` 到项目的测试辅助目录，以 `await testPage(t, browser)` 创建页面。清理钩子在导航和断言之前注册，成功、失败、超时都回收该用例的 context；套件 after/finally 再关闭自己创建的 browser。不要每个用例 browser.newPage 后一直留到整套结束；不要连接、关闭用户默认浏览器或按进程名杀进程。重复自动回归优先 headless；用户要求可见验收时，用一份可见浏览器顺序验收，不用多个成员同时重开同一套件。

同一源码、要求、配置和环境的有效回执可复用。负责人指定一位独立 QA 运行完整浏览器套件；实现者验证自己的改动，其他复核者检查已有回执与覆盖缺口。已有缺陷或产物变更时只重跑受影响部分；不能把别人的回执冒充自己执行，也不能为节省测试跳过独立验收。

繁體：共用一個測試專用瀏覽器，各用例以 fixture/teardown 回收自己建立的 context，套件無條件關閉自建瀏覽器；不要觸及使用者瀏覽器。由一位獨立 QA 執行整套瀏覽器驗收，其他成員復用仍有效的回執，變更或缺口才補測。

English: Share one owned suite browser, use a test-scoped context, register teardown before navigation, and always close the owned browser at suite exit. Use Playwright Test's page fixture or copy test-page.mjs for node:test. Never attach to or kill user browser profiles. Nominate one independent QA for the integrated suite; reuse current receipts and rerun affected checks only, without impersonating another reviewer or skipping independence.

References: https://playwright.dev/docs/test-fixtures ; https://playwright.dev/docs/api/class-browser#browser-new-page
