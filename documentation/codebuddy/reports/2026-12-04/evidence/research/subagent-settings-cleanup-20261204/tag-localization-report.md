# 标签选择器本地化与顺序整理

只修改 `ui/desktop/src/i18n/messages/` 的16个语言JSON，未修改其他产品源码或编译产物，未操作窗口。

- 补齐/对齐标签选择器14项文案和“基本信息”；保留简体中文 root 已完成的文案。移除16种语言中废弃的 addTag。
- 英文保留 FormatJS 的源提取排序；其余15种语言恢复 locale-before 快照中的共同键顺序，再添加新键。每个已有键继续使用当前值，没有用旧快照覆盖已有 dirty 文案。
- 本次写入前另备份到 `locale-before-tags-completion/`，语义差异检查确认未改本切片之外的任何既有键值，原有26个废弃子智能体模板键保持删除、菜单说明保持既有修订。
- zh-TW 文件完整、可解析；本次正常单次写入成功，没有重试、修改ACL或其他环境操作。

## 验证

- `node scripts/i18n-check.js`：exit 0。
- `node scripts/i18n-validate-locale.js`：exit 1，仅13种语言缺原有4个 sessionDraft 键；标签新增项无缺失、无额外键、无ICU占位符问题。
- `git diff --check -- ui/desktop/src/i18n/messages`：exit 0。
- 独立语义/顺序检查：16语言均未改无关文案；15个非英文语言保留原共同键顺序，英文保持排序；所有 addTag 清除。详情 `tag-localization-verification.json`。

未运行catalog编译；由root在标准源码预览启动时统一执行。既有13语言的sessionDraft缺口继续单列，不借本次标签任务补改。
