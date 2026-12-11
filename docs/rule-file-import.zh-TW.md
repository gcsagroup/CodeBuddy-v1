# 匯入 Codex / Claude 規則

頁面自動尋找 `CODEX_HOME` 與 `~/.codex` 的使用者規則（優先非空 `AGENTS.override.md`，其次 `AGENTS.md`），以及 `CLAUDE_CONFIG_DIR` 與 `~/.claude` 的 `CLAUDE.md`。相同目錄不重複掃描。「匯入並啟用」保留現有規則和草稿並立即儲存，相同文字不重複附加；新增對話即可使用。可預覽及重新掃描。

僅讀取上述已知檔案，不遍歷磁碟或專案，不讀取憑證，不修改來源。讀取錯誤及超過 256 KB 會逐項提示。仍可手動選檔。這是單次複製，不是持續同步；不展開 `@檔案` 引用或 Claude `rules/` 目錄。

參考：[Codex](https://developers.openai.com/codex/guides/agents-md/)、[Claude](https://code.claude.com/docs/en/memory)。未加入第三方程式碼或依賴。

在「設定 → 行為與回答 → CodeBuddy 規則」選擇規則檔案。支援 Codex 的 `AGENTS.md`、`AGENTS.override.md` 及 Claude 的 `CLAUDE.md`（UTF-8，最多 256 KB）。

先預覽，再附加至編輯區；保留現有草稿，取消不變更內容。檢查後儲存，重新開啟可確認結果。來源檔案不會修改；儲存前若目標檔案被外部修改，會提示衝突。

手動選檔同樣是單次文字複製，不是自動同步。此頁規則具有全域範圍，請勿誤匯入僅適用於某專案的規則。`@檔案引用`、目錄範圍及其他產品工具設定不會自動轉換或展開。
