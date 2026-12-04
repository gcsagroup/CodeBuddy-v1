# 智能体标签：交互与异步保存验证

2026-12-04，当前工作区 `C:/Users/admin/Documents/ChatGPT/codebuddy-v1`，分支 `codex/custom-agent-teams-20261130`。仅负责 `AgentTagsInput.tsx` 与 `CustomAgents.test.tsx`；父级在 `CustomAgents.tsx` 接入 `disabled={busy}`，后端 schema/catalog/draft/team 与本地化由其他修改者负责。

## 原因与修复

- 重复标签被 react-select 隐藏后，Enter 没有 focusedOption，库返回而不清输入；后续词会拼到重复词后，且 Enter 可能提交整个表单。外层在库完成选择/创建后消费剩余 Enter，重复值清输入；组合输入与229保持库行为。
- 中文输入测试需包含真实 compositionstart/end 序列。已有库用 document composition 状态，而不是仅看模拟 keydown 上的 isComposing；保留过程中不添加、不保存与完成后正常添加断言，并补229。
- 保存期间父 fieldset disabled 只能可靠禁止原生输入，react-select 删除标签是 div，仍能改变草稿，随后被保存回执覆盖。已补 `disabled`（默认false）、库的 `isDisabled` 与 add/onChange/onInputChange 防写。回归在延迟保存 Promise 期间强制点击删除 div，原实现真会删除；修后不会。还检查输入/菜单禁用及回执后重开值一致。

## 已执行

目录：`ui/desktop`。均使用已授权本地 Node 与既有工具，无下载或环境更改。

```powershell
& 'C:\Program Files\nodejs\node.exe' ..\node_modules\vitest\vitest.mjs run --maxWorkers=1 src/components/custom-agents/CustomAgents.test.tsx
```

首次标签修复后全文件 35/35 通过，退出0，67.51s。此后新增异步保存回归和 disabled 修复，未重跑整文件；改为下列相关8项验证。

```powershell
& 'C:\Program Files\nodejs\node.exe' ..\node_modules\vitest\vitest.mjs run --maxWorkers=1 src/components/custom-agents/CustomAgents.test.tsx -t 'locks user tags|user tags|preset tags|user tag|preset with tags|empty tag'
```

最终8/8通过，退出0，21.75s；原始输出 `agent-tags-async-test.txt`。覆盖常用预设选择、自建、重复输入、组合输入、失焦立即保存、删除最后标签为[]、16项后删除替换、默认模板复制保留/不改直接apply零save，以及异步保存锁定。

```powershell
& 'C:\Program Files\nodejs\node.exe' ..\node_modules\eslint\bin\eslint.js src/components/custom-agents/AgentTagsInput.tsx src/components/custom-agents/CustomAgents.test.tsx --max-warnings 0 --no-warn-ignored
```

退出0；日志 `agent-tags-eslint.txt`。两文件 `git diff --check` 退出0。

## 边界

本任务验证是 React/DOM 组件集成测试，模型请求、保存网络回执用可控 mock；不是后端持久化或真实桌面验收。后端已只读核对：tags可选、缺省保持缺省、[]明确清空；校验16项每项200字符并去空格/去重；draft与team覆盖复用同一profile校验；catalog只将标签作目录检索/展示，权限判定不读取tags。后端运行测试结果由负责者独立报告。

真实窗口由父级统一操作，本子任务未执行；本轮父级收到物理Esc后已停止CU。没有把DOM通过写成产品验收通过。未提交、未推送。
