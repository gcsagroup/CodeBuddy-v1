# 保留版本逐輪驗收

舊版為本輪開始時的本機原始碼。每次啟動新的預覽程序，以首頁輸入框可用且歷程入口可見為終點。清除本輪 SDK 快取憑據後單列首次建置，其後三組按舊新、新舊、舊新執行。作業系統檔案快取未清除，安裝版未測。

## 完整開發預覽啟動與長對話

| 輪次 | 啟動（秒） | 重新整理（秒） | 重開（秒） | 跳至首輪（秒） |
| --- | ---: | ---: | ---: | ---: |
| 首次建置快取 | 22.234 → 23.191 | 2.501 → 2.578 | 0.693 → 0.955 | 0.780 → 0.721 |
| 1 | 22.287 → 19.791 | 2.546 → 2.536 | 1.014 → 1.008 | 0.772 → 0.744 |
| 2 | 23.235 → 19.232 | 2.470 → 2.526 | 1.034 → 0.963 | 0.732 → 0.613 |
| 3 | 22.835 → 19.508 | 2.475 → 2.515 | 0.853 → 1.496 | 0.620 → 0.769 |

## 真實 JSON 任務

三組使用同一原模型 deepseek-v4.1-flash:1017、max、32,000 和實際 ACP 主 Agent。六次均獨立驗證輸出僅含 a=2、b=7。Token 含標題請求，計時自 session/prompt 至完成。SDK 建置改動在六次之後實施，只改開發預覽準備。已核對每組模型端原始碼與對應桌面版本一致，30 個 SDK 產物逐檔相同。

| 輪次 | 任務耗時（秒） | 全部 Token | 主要請求數 |
| --- | ---: | ---: | ---: |
| 1 | 9.919 → 9.122 | 27,846 → 27,871 | 4 → 4 |
| 2 | 9.658 → 9.653 | 27,809 → 27,639 | 4 → 4 |
| 3 | 13.140 → 16.292 | 35,303 → 37,421 | 5 → 5 |

## 處理與界線

設定模組將預設檢查範圍收窄至指定輸入與相依檔案，可用已有的工具證據驗證。保留自訂指引。本輪六次均未列目錄或讀取 sum.cjs，兩版逐輪主要請求數相同。第三組舊版將正確的 Int64 誤報為型別錯誤並再次檢查，本版將 2.0、7.0 重寫為等值的 2、7。上輪第二組讀取 sum.cjs 後，模型回報該函式做減法並另外計算，該讀取未用於最終加總。預設指引、工具標籤內的列目錄範例及檔名均是可能線索，尚無單句因果證據。兩側繼承相同的 13,065 UTF-8 位元組專案說明。

開發預覽繼續使用已安裝的 tsc，核對編譯狀態及登記的所有產出檔。失敗或中斷後下次完整編譯，缺失或損壞的檔案可重建。SDK 共用鎖由 SQLite 隨程序退出釋放。首頁的 MCP 應用元件改在實際顯示卡片時載入。上表包含三組熱啟動及首次建立快取的成本。

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · 本機未提交，未推送或發佈。

[ACP](D:/CodeBuddy-v1/.local/retained-pairs-20261202/audited.json) · [Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/final-start.json) · [512 turns](D:/CodeBuddy-v1/.local/retained-pairs-20261202/extended-after.json) · [Launcher](D:/CodeBuddy-v1/.local/retained-pairs-20261202/launcher-tests.log) · [UI](D:/CodeBuddy-v1/.local/retained-pairs-20261202/ui-tests.log) · [Settings](D:/CodeBuddy-v1/.local/retained-pairs-20261202/settings-tests.log)

## 驗收與限制

2,514 則訊息的桌面測試通過首頁、歷程、重新整理、重開、首輪、中段及末輪檢查。第三組重開 0.85→1.50 秒，仍有波動。原生 Harness 使用本機模型替身完成 512 輪、480 次實際檔案讀取，重開還原 5,129 筆事件，四類活動資源歸零，最後的回呼已回收。強制 GC 後 JS 堆積 47.12→68.63 MiB，保留歷程閒置時 68.60 MiB，未測多日記憶體上限。

MCP 卡片初測停在折疊的工具群組，第二次展開後收到網路設定拒絕。在僅設定本機端點的隔離測試檔案啟用網路後，實際視窗顯示圖表。首頁未載入 MCP 算繪元件，展開後才載入元件及代理 iframe。首個測試程序強制退出，已確認其三個程序結束。自動審批拒絕遞迴清理四個已核對的實驗輸出目錄。 [MCP Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/chart-profile-6AvWOF-receipt.json)

- `node --test runtime/tests/settings-runtime.test.mjs` — 16/16, exit 0
- `node --test --test-concurrency=1 scripts/prepare-preview-sdk.test.cjs scripts/start-harness-preview.test.cjs` — 12/12, exit 0. [SIGTERM](D:/CodeBuddy-v1/.local/retained-pairs-20261202/interrupt-test.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ToolCallWithResponse.test.tsx src/components/ConversationTimeline.test.tsx src/components/ProgressiveMessageList.test.tsx` — 127/127, exit 0
- `node ../node_modules/typescript/bin/tsc --noEmit`, `eslint src/components/ToolCallWithResponse.tsx --max-warnings 0` — exit 0
- `node .local/retained-pairs-20261202/pairs.cjs`, `node .local/retained-pairs-20261202/final-start.cjs`, `node --expose-gc .local/retained-pairs-20261202/native-soak.mjs after --soak` — exit 0

[settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs) · [ToolCallWithResponse.tsx](D:/CodeBuddy-v1/ui/desktop/src/components/ToolCallWithResponse.tsx) · [start-harness-preview.cjs](D:/CodeBuddy-v1/scripts/start-harness-preview.cjs) · [prepare-preview-sdk.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.cjs) · [prepare-preview-sdk.test.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.test.cjs) · [.gitignore](D:/CodeBuddy-v1/.gitignore)
