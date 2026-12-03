# 导入 Codex / Claude 规则

在“设置 → 行为与回答 → CodeBuddy 规则”点击“选择规则文件”。支持 Codex 的 `AGENTS.md`、`AGENTS.override.md`，以及 Claude 的 `CLAUDE.md`（UTF-8，不超过 256 KB）。

先预览，再点击“追加到编辑区”。现有草稿保留；取消预览不会改动草稿。检查内容后点击“保存”，重新打开页面可查看已保存规则。源文件不会修改。保存前若目标规则被外部修改，将提示冲突。

页面会自动发现本机用户级规则：`CODEX_HOME` 与 `~/.codex`（优先非空 `AGENTS.override.md`，其次 `AGENTS.md`），以及 `CLAUDE_CONFIG_DIR` 与 `~/.claude` 中的 `CLAUDE.md`。相同目录不会重复扫描。点击来源旁的“导入并启用”直接保存，保留已有内容和草稿；相同文本不会重复追加，新建会话即可使用。可展开预览或重新扫描。

自动发现只读上述文件，不遍历磁盘或项目，也不读取登录凭据。来源不会被修改；读取失败、文件过大、文本无效会单独提示。未发现时可继续手动选文件。这是一次性文本复制，不是持续同步；`@文件引用`、Claude 的 `rules/` 子目录、目录范围和其他产品的工具配置不自动转换或展开。

参考：[Codex 规则发现顺序](https://developers.openai.com/codex/guides/agents-md/)、[Claude 用户级规则](https://code.claude.com/docs/en/memory)。复用发现范围和优先级设计，无新增第三方依赖或复制外部代码。
