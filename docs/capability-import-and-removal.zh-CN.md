# 技能工具导入与视频、通话移除

2026-11-30。本批仅处理原需求第 2、3 项，包含补充的 Claude Code；不合并自定义智能体和子 Agent。

[繁體中文](capability-import-and-removal.zh-TW.md) · [English](capability-import-and-removal.en.md)

## 使用

打开设置 → **导入与导出** → 扫描。自动发现本机 Codex、Claude Code 和共享技能目录；“扫描位置”可指定应用根目录、项目目录及额外技能目录。项目配置只扫描明确填写的项目，不遍历全部项目。

查看来源、路径、可导入/已添加/冲突/需要适配状态，勾选内容并导入。技能可以复制为独立副本，也可以共享原目录。复制保留相对参考文件；共享不会修改源文件，源内容更新会被技能目录检测。名称冲突不覆盖已有内容，共享同名项仍遵守既有来源优先级。

新增技能默认关闭，请到“管理技能”启用。MCP 配置同样默认关闭，请到“管理 MCP 工具”检查命令、地址、凭据、连接及可用工具后启用。导入成功不等于连接成功，也不等于工具执行成功。

## 兼容范围

| 来源 | 技能 | MCP |
| --- | --- | --- |
| Codex | 实际 Codex Home 的 skills、用户共享 `.agents/skills`、所选项目 `.agents/skills` | `config.toml` 的 `mcp_servers`，包括所选项目 `.codex/config.toml` |
| Claude Code | `.claude/skills`，支持自定义 Claude Code Home 和项目目录 | 用户 `.claude.json`、指定项目对应条目及项目 `.mcp.json` |

支持标准本地 `SKILL.md` 和附属文件。Claude 专用 hooks、fork context、agent/model/allowed-tools、动态命令及参数替换标记为需要适配，不冒充已经兼容。旧 `.claude/commands`、云端插件和内置工具不在此次自动转换范围。

MCP 支持基本 stdio 与 HTTP 配置、静态环境变量/请求头、凭据变量引用，以及 Codex 的非空 `enabled_tools` 、启动超时 `startup_timeout_sec` 和工具超时。变量引用需在 CodeBuddy 配置，不能沿用另一应用的登录会话。SSE、动态 headers helper、命令参数变量替换、deny list 等无法完整映射的字段会拒绝导入并说明。没有静默放宽权限。

扫描会检查 Codex 已启用且只有一个本地缓存版本的插件。可独立运行的 MCP 配置可选。插件技能说明和依赖 Codex 专用能力的服务会列入“需要适配”。可以搜索名称查看原因。扫描会标明来源已停用的服务，并检查明确指定的工作目录和程序路径。通过 PATH 查找的命令、运行依赖和登录权限仍要在工具箱中测试。请核对返回工具和实际调用的服务名，尤其是多个服务提供同名工具时。

扫描不执行脚本、启动 MCP、安装依赖或登录。扫描快照有效期 10 分钟，并绑定原连接；导入前复核源文件变化。MCP 凭据经过现有加密存储，不在扫描列表显示。复制技能使用已有安全文件树规则，内部符号链接等不支持内容会报错；共享原目录适合不需要复制的场景。

第一版没有双向同步 MCP 配置或自动覆盖更新。更新已导入的 MCP 可在工具管理中编辑；重新扫描会识别已登记连接。

格式依据：[Codex 技能](https://learn.chatgpt.com/docs/build-skills)、[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)、[Claude 技能](https://code.claude.com/docs/en/skills)、[Claude MCP](https://code.claude.com/docs/en/mcp)。采用现有 YAML/TOML 解析依赖与宿主接口，未引入外部参考实现或新依赖。

## 删除范围

- 移除右侧“打电话”标签、主对话电话入口、专用通话页面与 `/voice-call` 服务，旧页面选择回到工作面板首页。
- 视频生成不再注册到会话或智能体工具目录；设置不再提供视频默认模型、视频模型发现及视频生成测试。旧设置不能恢复这些入口。
- 保留麦克风语音输入、独立朗读、图片生成、媒体库及已有视频文件。历史媒体数据不做破坏性迁移。

## 验证记录

工作区：`D:\CodeBuddy-v1`，分支 `main`，基准 revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加本批未提交修改。未提交、推送或创建分支。

相关 `node --test` 覆盖导入映射、复制/共享、加密、源变化、权限和 Library/Compat 集成；前端 Vitest 覆盖设置入口、导入选择与重试、图片设置和工作面板。实际结果由本批 `.local/capability-*.log` 记录。桌面验收使用 `.local/capability-import-acceptance/profile` 隔离数据目录，启动入口为 `start-preview.ps1`；真实模型、云端付费媒体及 macOS 未因此自动获得验收结论。

环境事件：最初通过 Corepack 调用 pnpm 测试时意外触发依赖整理及 SDK 生成，发现后中止。输出显示下载 0，但依赖目录发生变动；未手动修复或重装依赖。后续使用现有 package.json 的 npm 测试脚本；生成源码无额外 Git 内容差异。此事与产品测试结果分别记录。

## 本轮最终验收

- 后端：node --test runtime/tests/library.test.mjs runtime/tests/library-compat-integration.test.mjs runtime/tests/capability-import.test.mjs runtime/tests/shared-skills.test.mjs runtime/tests/media-services.test.mjs runtime/tests/comfyui-skill.test.mjs，退出码 0，58 项通过。包含真实 ACP 服务的共享登记回归。
- 前端：相关 Vitest 25 项通过；此前图片设置与工作面板 60 项通过；typecheck 与定向 ESLint 通过。
- i18n 英文提取一致性、简体及繁体校验通过；全语言校验仍失败：13 个其他语言各缺少 4 个既有 sessionDraft 键，已用 HEAD 核实为基线问题。本次新增入口已补齐所有语言。
- 当前源码 Electron：Codex 技能复制、Claude 技能共享、默认停用、启用确认及保存通过；Claude 启用状态重启保留。Claude HTTP MCP 导入、工具列表展示、启用保存通过。图片设置仅显示图片模型；工作区没有打电话标签，主对话保留按住说话。
- 未通过完整验收：本地 MCP 的“测试连接”一直等待，尚未取得成功回执；不能声称真实工具调用或完整 MCP 端到端通过。真实模型、云端服务、macOS、安装包未验收。
- 桌面来源 sourceHash：2f371df4895b9b066ffbd312b26f61b9743163f086e43e63b5627243a95eca18；截图与启动回执在 .local/capability-import-acceptance/。仅本地修改，未提交或推送。
- 环境补充：i18n:extract 内部再次调用 pnpm 并触发同类依赖整理，已中止；后续直接运行现有校验脚本。未擅自恢复或重装依赖。

## UI · 2026-11-30

界面参考更新：采用分类开关、导入结果摘要和带数量的扫描详情页签；单项选择及复制/共享方式收起展示，添加目录展开扫描位置设置。仅调整导入界面，未扩大智能体改造范围。当前源码桌面已验证分类批量导入、结果摘要、目录展开收起及详情页签切换。

![Import categories reference](assets/agent-center-plan-2026-11-30/import-categories-reference.png)

![Import result reference](assets/agent-center-plan-2026-11-30/import-result-reference.png)

## 补充完整验收 · 2026-11-30（覆盖上文待验收结论）

范围为本批第 2、3 项及相关回归；Windows 当前源码 main / 77db4b63c 加未提交改动，sourceHash 407d5e8dac4b19679ea1e37952c9e9ac3013638c8f98c82b55a936a697fc3f4f，restartRequired=false。没有打包、提交、推送。

### 自动化

| 检查 | 结果 |
| --- | --- |
| Node：capability-import、shared-skills、library、library-compat-integration、media-services、comfyui-skill、mcp-task-execution | 79 通过，退出码 0 |
| Node：acp-contract 全文件 | 30 通过，退出码 0 |
| Node：media-library、speech-playback | 18 通过，退出码 0 |
| Vitest：CapabilityImportSettings、SettingsView、settingsNavigation、ImageGenerationSettings、WorkspacePanel、ExtensionModal | 99 通过，退出码 0 |
| npm run typecheck；i18n-check.js；i18n-validate-locale.js zh-CN zh-TW | 通过，退出码 0 |

Node 命令使用 node --test 加上述 runtime/tests/<名称>.test.mjs；Vitest 使用 npm run test:run -- 加对应组件测试路径。日志保存在 .local/capability-import-acceptance/ 的 backend-full.log、acp-full.log、retained-media-speech.log。全语言校验既有 13 种语言各缺少 4 个 sessionDraft 键的问题仍未改变，不能声称仓库全部门禁通过。

### 真实桌面与真实模型

- Codex stdio 从 config.toml 导入，默认停用；界面测试连接成功：177 毫秒、1 个工具。启用后真实模型调用 check，收到 CODEX_STDIO_VERIFIED_2648。
- Claude HTTP 从 .claude.json 导入；界面连接成功：36 毫秒、1 个工具。模型调用 health，服务端 tools/call 与 Harness 工具结果均收到 ACCEPTANCE_MCP_VERIFIED_7319。
- 使用实际配置的 gemma-4-26B-A4B-it-uncensored-FP8-W8A16，经桌面正常发送任务、官方 Harness 执行。项目会话 4493597b-123f-44b8-8d55-54e02290e482 在约 29 秒完成，真实 skill 调用加载 accept-codex / accept-claude，再由 read 读取复制技能引用文本 Fixture reference retained. 与共享源更新文本 CLAUDE_SHARED_UPDATED_5826。没有 write/edit/shell 调用。
- 技能重启保留、分类批量导入、默认关闭、启用保存、结果摘要、详情切换已验证。工具箱使用次数与真实调用一致。
- 将测试表单临时改为无效回环地址，明确显示连接测试失败；放弃未保存改动，原配置未覆盖。
- 主对话曾使用错误的 read_mcp_resource 读取本地文件并重复尝试，已停止；本次文件能力验收采用具备本地 read 的普通项目会话，不把前一次尝试写成通过。

### 发现并修复的回归

移除视频注册后，runtime/compat.mjs 的媒体任务轮询和会话取消仍引用 comfyuiVideoTool，真实运行产生内部错误。已改为仅处理图片任务；显式拒绝视频任务操作，历史视频任务文件保留。runtime/tests/acp-contract.test.mjs 覆盖图片列表、取消隔离、拒绝视频和保留历史文件。重启到修复版后，本次运行日志没有新增 _codebuddy/media/jobs 错误（日志文件中保留旧进程历史错误）。

证据：final-real-model-evidence.json（原生工具回执）、mcp-wire.jsonl、stdio-wire.jsonl、mcp-connected.png、codex-stdio-connected.png、mcp-failure-visible.png、final-real-model.png，均在 .local/capability-import-acceptance/。

边界：验收为 Windows 源码预览和本地受控 MCP 服务，加实际局域网模型；不等同于 macOS、安装包、任意第三方 OAuth/云端工具兼容性验收。保留麦克风和朗读入口及相关自动化通过，未进行真人录音与听感测试。旧 MCP 等待已被本轮成功/失败真实回执取代，但此前等待的根因没有足够证据归因。

验收收尾：已在隔离预览中停用两个测试 MCP，关闭其辅助进程，保留验收会话、日志及当前最新版预览供查看。

## 导出技能与 MCP 工具配置

设置页更名为“导入与导出”。扫描详情下方提供“导出内容”卡片，点击“导出…”选择 ZIP 保存位置；展开“选择内容与了解更多”可分别选择技能和 MCP。取消保存不生成文件，保存失败会显示错误。

导出全局及已注册共享技能（含附带文件）、已配置 MCP（包括关闭的连接）；不导出插件内置技能、项目专属技能、对话或登录状态。重复技能使用独立目录，不覆盖。超过 32 MiB 或 4096 文件会明确拒绝。无法读取的技能不静默漏导；技能内部符号链接不打包。

ZIP 中 `skills/` 保存技能，`config.toml` 保存禁用状态的 MCP 配置，`manifest.json` 记录内容与待填写变量。MCP 环境变量、请求头值替换为变量引用，URL 查询值替换为 `REPLACE_ME`。命令、参数及技能原文可能包含敏感信息，分享前需自行检查；ZIP 不加密。不会启动 MCP 进程或修改源配置。

重新导入：解压 ZIP，将“扫描位置”的 Codex Home 指向解压目录，扫描并选择导入。补齐变量、URL 查询值和目标机器路径后再启用。支持的工具白名单和超时保留；无法保留限制的配置明确拒绝导出。

实现复用锁定 Harness 分发中的 fflate 0.8.3（MIT），不新增依赖安装。依据：[fflate ZIP API](https://github.com/101arrowz/fflate/blob/master/docs/functions/zip.md)。库管理负责读取技能文件，设置模块提供 MCP 配置，导出模块只组合只读快照；保存复用桌面文件对话框和文件写入接口。

### 本轮导出验收（2026-11-30）

源码：`D:\CodeBuddy-v1`，`main`，HEAD `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加未提交改动；官方 `start-preview.ps1` 启动，运行时源码哈希 `1e7262712ca3c17e6d447763996e4e6070f2d31d59346e0e3e9ffe5137918fde`。

- `node --test runtime/tests/capability-import.test.mjs`：9 通过，退出码 0，包含真实 ACP、ZIP 回读、二进制资源、脱敏、重新导入、限制及无内容边界。
- `npm run test:run -- src/components/settings/CapabilityImportSettings.test.tsx src/components/settings/CapabilityExportSettings.test.tsx src/components/settings/SettingsView.test.tsx src/components/settings/settingsNavigation.test.ts`：22 通过，退出码 0。
- `npm run typecheck`：退出码 0；`node ui/desktop/scripts/i18n-compile.js`：退出码 0。
- 真实 Windows 桌面：点击导出、原生另存为窗口保存成功，磁盘 ZIP 5,253,188 字节、184 文件、6 技能及 5 MCP。核对相对引用文件，解压后经真实导入 UI 扫描发现 5 个 MCP；未重复导入或启用这些连接。再次导出并在原生窗口取消，无虚假成功提示，扫描路径已复位。
- 本地证据：`.local/capability-import-acceptance/export-evidence.json`、`export-final-ui.png`、`desktop-export.zip`。解压验收目录清理遭自动审批 `blocked by policy`，保留 `export-roundtrip`。未提交、未推送、未生成安装包，未进行 macOS 验收。

### 界面简化（2026-11-30）

默认只显示“从其他应用导入”“导出到文件”两个卡片。扫描位置与结果明细折叠，目录输入仍可展开配置；无新内容时隐藏选择行和零项导入按钮。导出选项、凭据说明继续按需展开。移除重复标题、重复扫描按钮和多层装饰边框。仅前端布局与文案变化，未修改导入导出协议。

6 项相关组件测试通过。当前源码桌面热更新后实测扫描、空状态、展开目录/明细、导出选择及一屏可见通过；截图 `.local/capability-import-acceptance/simple-import-export-verified.png`。
