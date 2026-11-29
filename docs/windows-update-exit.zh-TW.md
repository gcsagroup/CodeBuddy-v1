# Windows 更新前結束應用程式

2026-11-29 驗收通過，範圍為 Windows 目前使用者版 `D:\CodeBuddy`，全程使用獨立測試資料。舊版覆蓋升級、執行中更新阻擋、取消結束後任務繼續、再次確認結束、結束後自動續裝及完成頁啟動均已實測。補齊對話草稿後，最終套件 `build-HSeQ18` 再次完成真實覆蓋安裝：A/B 草稿切換與更新後還原正確；傳送 A 收到真實模型 `A_OK`，A 清空且 B 保留，再次正常重新啟動結果不變。95 項桌面自動化測試、9 項原生安裝程式測試、型別檢查、ESLint 與語言資源檢查均通過。不涵蓋 macOS、全機安裝或同一對話的多視窗同時編輯。

使用者取消應用程式內的結束確認後，可在安裝程式點選「再次请求退出」。按鈕短暫防抖後恢復；再次請求仍由應用程式確認，不將已送出請求視為結束成功。只負責交接請求的第二個程序立即結束，不啟動後端或進入主要實例的非同步清理流程。

安裝程式只偵測目標安裝目錄的應用程式及背景程序，不阻擋其他安裝目錄或原始碼預覽；無法確認程序路徑時停止寫入。

互動安裝提供「退出並繼續更新」「重新偵測」「返回 CodeBuddy」「暫不更新」。每兩秒重新偵測，結束後自動繼續；三十秒後提示處理應用程式確認或手動結束，不強制終止。取消等待不撤回已送出的結束請求，也不繼續安裝。

目標執行檔以 `--codebuddy-exit-for-update` 將請求交給既有實例。桌面核對執行檔路徑，沿用任務確認、草稿儲存和執行階段關閉流程。開發實例及其他安裝實例拒絕請求。若目標已結束，請求程序直接結束，不建立新聊天。

舊版本不支援時可手動結束。僅剩背景程序時不啟動新應用程式。靜默安裝不主動結束應用程式；`PrepareToInstall` 在寫入前再次檢查。

驗證命令：`node --test scripts/installer-update-exit.test.cjs scripts/installer-ui.test.cjs`（9 項、結束碼 0）；桌面 Vitest 執行 `draftStore.test.ts`、`newTaskDraft.test.ts`、`SessionDraftBoundary.test.tsx`、`ChatInput.test.tsx`、`ChatInput.queue.test.tsx`、`installerExit.test.ts`（95 項、結束碼 0）。`tsc --noEmit`、變更檔案 ESLint、語言資源檢查及 `node scripts/build-harness-windows.cjs --installer=inno` 結束碼均為 0。安裝程式真實覆蓋升級紀錄亦記載結果 0。原生夾具與真實產品驗收分別執行，未互相替代。

參考：[Inno Setup](https://jrsoftware.org/ishelp/topic_setup_closeapplications.htm)、[Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications)。

既有對話的輸入草稿依對話 ID 儲存，沿用桌面草稿儲存與結束時寫入。切換對話或重新啟動後還原對應草稿；讀取失敗時先顯示重試，避免空白輸入覆寫原草稿。後端接受傳送後才清除本次提交的草稿，傳送失敗或等待期間新增的內容保留。草稿儲存獨立於聊天紀錄，不遷移、刪除或改寫聊天歷史。此功能無法還原安裝前已遺失的草稿。

建置來源：`221c02f6277ea0a7785002596990ad44991aae70` 加本次修復，候選程式碼在驗收期間雜湊未變。app.asar SHA-256：`ac4f3ba3c5234a82a744f1e98c08a8a4d2bd8839ed1c841fd219dd4e02486815`；安裝包 SHA-256：`eb7987857e61b3b01d62788d075bfa58738a3d2ba5801b59944752f41b207ef5`。本機證據位於 `.local/update-product-20261129/`，包含 `session-draft-source.json`、`session-draft-tests-final.log`、`fixed-installer-tests.log`、`draft-active-upgrade.log` 及其 `.install.log`；備份與測試資料不提交。個人聊天資料未參與測試，另一個 `C:\Program Files\CodeBuddy` 安裝的程式雜湊保持不變。
