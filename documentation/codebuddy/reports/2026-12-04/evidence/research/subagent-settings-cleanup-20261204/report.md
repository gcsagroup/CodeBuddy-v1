# 旧子智能体配置入口清理

本切片在 `codex/custom-agent-teams-20261130`（基线 `4f42f0d10e240af53d8f149f7eef1fa91872a7b1`）完成，未切换工作区，未安装依赖，未提交或推送，未操作真实窗口。

## 改动边界

- 删除设置页中重复的自定义子 Agent、新增按钮、默认探索/网页角色模型卡片和配套前端编辑状态。
- 只保留既有 `SubagentLimitsSettings`，继续使用 `subagentLimits` 读取/保存入口；并行数量和递归深度沿用已有值与校验。
- 不读取、重写或删除 `subagentTemplates`；不删原生普通子智能体、探索、浏览器工具，也不动统一智能体库。
- 清理直接调用方的旧编辑导航状态，使返回设置菜单后再进入仍保留未保存的运行限制。
- 对 16 种语言移除 26 个不再被源码使用的旧模板 UI 文案，仅另改一条菜单说明；保留运行限制使用的 retry key。

## 验证

- 修前定向回归能重现旧新增按钮仍存在（Vitest exit 1）。
- 修改后 3 个目标文件、15 项测试通过（Vitest exit 0）：`SubagentTemplateSettings.test.tsx`、`SubagentLimitsSettings.test.tsx`、`ModelsAndRuntimeSettings.test.tsx`。覆盖旧入口消失、只读取运行限制、保存不触碰旧模板、草稿导航保留和原有限制保存失败行为。
- 使用现有 `@formatjs/cli` 提取实际源码文案，exit 0；`node scripts/i18n-check.js` exit 0。
- 4 个相关 TS/TSX 文件 ESLint exit 0（日志 `lint.log`）；`git diff --check` exit 0。
- `node scripts/i18n-validate-locale.js` exit 1：13 种语言在本次修改前已经缺少 4 个 `sessionDraft.*` 文案，未顺手扩修。修改前快照在 `locale-before/`，前后缺口证据在 `preexisting-locale-gaps.json`。
- 第一次 ESLint 误从仓库根运行，未找到配置；改回现有 `ui/desktop` 工作目录使用同一工具后通过。没有改验证配置或入口版本。

## 尚未验证

真实窗口视觉/交互由 root 统一复测；本切片未把组件测试当作产品 E2E。根节点仍需统一处理已有多语言缺口及整体构建身份。
