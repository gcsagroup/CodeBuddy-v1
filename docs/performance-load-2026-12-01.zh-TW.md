# 重新整理鏈路繼續優化與驗收（2026-12-01）

基線是本輪開始的工作區，已包含之前優化，並非最初版本。`D:\CodeBuddy-v1`，`main@77db4b63cb9bdef191d3ba9bb60142bf36373adb`；開始時 171 條 dirty 記錄，保留其他修改。沒有建立分支、提交、推送、安裝相依套件或替換安裝版。

## 變更

`runtime/compat.mjs` 僅在原生中斷需要對應最新請求時重新讀取 updates，正常結束不再複製整份歷史；非同步檢查期間的新訊息仍受保護。`ConversationTimeline.tsx` 對時間軸及各預覽按鈕使用 memo，僅更新變化的可見性或文字。沒有改動 Harness、權限、持久化、ACP 或 owner。

回歸位於 `runtime/tests/main-conversation.test.mjs` 與 `ui/desktop/src/components/ConversationTimeline.test.tsx`。修復前分別重現多餘歷史讀取、重繪全部八個而非四個受影響按鈕；修復後通過，並驗證預覽更新與訊息 ID 導覽。

## 真實桌面數據

官方開發入口 `scripts/start-harness-preview.cjs`，同一隔離 profile，2514 則訊息/3125 筆更新。每輪正常重啟，依 before/after/after/before/before/after 交替；首次開啟預熱後計時，沒有並行建置檢查。不是冷啟動測試，其他專案活動及每側三個樣本仍限制結論。

| 項目 | 修改前 ms | 修改後 ms | 中位數 |
| --- | --- | --- | --- |
| 重新整理 | 4227 / 3270 / 3782 | 3250 / 4027 / 3349 | 3782 → 3349，減少 11.4% |
| 快取會話重開 | 1006 / 922 / 1058 | 948 / 1046 / 895 | 1006 → 948，減少 5.8% |
| 對應後端載入 | 254 / 333 / 337 | 226 / 266 / 236 | 333 → 236 |
| recoveryAndRun 階段 | 58 / 79 / 75 | 0 / 0 / 0 | 毫秒取整 |

第二組修改後仍較慢，不能宣稱穩定全面提速。六輪末尾距離均小於 4 px。20 次不重新整理連續重開後，JS 堆 86.84 → 88.47 MB、原生堆 7.28 → 7.36 MB、DOM 853 → 852、監聽器 601 → 593；不是多日零洩漏證明。

## 驗證與限制

已有 Node 24.20.0：

- `node --test runtime/tests/main-conversation.test.mjs runtime/tests/ordinary-chat-failure-replay.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/harness-authority-acp.test.mjs`：退出 1，52/53 通過。
- ui/desktop cwd：`node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ConversationTimeline.test.tsx src/components/BaseChat.readonly.test.tsx`：退出 0，29/29；新增預覽更新斷言後單獨重跑 Timeline 2/2 通過。
- `node ../node_modules/typescript/bin/tsc --noEmit`：退出 0。
- `node ../node_modules/eslint/bin/eslint.js src/components/ConversationTimeline.tsx src/components/ConversationTimeline.test.tsx --max-warnings 0`：退出 0。

後端既有主對話工作區記憶體測試，建立未儲存的 ordinary 會話後被現有權限檢查拒絕（workspace_identity_unavailable）。恢復本輪前 compat 仍重現同樣失敗；未修改該舊用例或放寬權限，不宣稱全部測試通過。臨時元件剖析曾因 CRLF 匹配錯誤編譯失敗，已恢復、修正並移除。

啟動、Token 及完整模型任務本輪未重測，沒有模型消費或重跑舊評測。證據 `.local/performance-load-20261201/` 保留且不提交。交付工作區及開發入口驗收，未交付安裝包。

## 最終桌面驗收與證據邊界

六輪計時腳本 `compare.cjs` 退出 1：六輪計時與互動斷言完成後，Playwright 截圖等待字型逾時。失敗保留於 `failure.json`，整條命令不能記為通過。隨後僅複驗互動，`accept-interactions.cjs` 退出 0：真實桌面的歷史切換、時間軸提示與跳轉、向上載入、對話搜尋均通過，無頁面錯誤、無模型呼叫。使用原生 CDP 截圖並人工核對 `acceptance.png`，字型狀態為 loaded。未重跑六輪計時。

最終預覽來自目前工作區，已正常關閉，啟動回執為 stopped、desktopExitCode 0。四個修改檔案的 SHA256 已與 `source-identity.json` 核對一致，臨時 BaseChat 探針已精確還原。原始碼身分為 `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加本機未提交修改；未提交、未推送、未替換安裝版。
