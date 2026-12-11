# 歷史渲染與開發版記憶體優化驗收（2026-12-01）

已實作歷史首屏、快取會話重開及開發效能記錄回收優化。啟動、真實模型耗時與 Token 本輪未重新測量，不能宣稱全部達標；已安裝應用程式未更新。

## 來源與變更

`D:\CodeBuddy-v1`，`main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`；開始時 167 條 dirty 記錄，保留其他修改。沒有建立分支、提交、推送、安裝相依套件或替換安裝版。

- `BaseChat.tsx`：既有首屏窗口目標 40 → 12 條，保留完整輪次及向前載入；保留遮罩下定位，移除重複捲動。
- `ProgressiveMessageList.tsx`：外層處理完成/導覽回調，正文使用 memo，真實內容與 context 仍更新。原本依訊息數整除 20 清理 DEV 效能記錄，改成列表提交時檢查 10,000 條緩衝閾值；下次提交前可能短暫超過。沒有刪除歷史、回執或模型上下文，不改 Harness、權限、持久化或 owner。
- `ProgressiveMessageList.test.tsx`：驗證回調切換與真實訊息更新、12/40 條窗口向前載入，以及 DEV 回收與非 DEV 保留。

## 真實桌面結果

官方 `scripts/start-harness-preview.cjs` 啟動目前 worktree，隔離 profile：2514 則訊息/3125 筆更新約 19 MB；另有 60 則短問答。沒有模型呼叫，不是正式包冷啟動測試。

基線包含上一輪優化；依 before/after/after/before/before/after 交替，各三次。新增 DEV 清理前的 UI 對照：

| 指標 | 修改前 ms | UI 候選 ms | 中位數 |
| --- | --- | --- | --- |
| 重新整理至歷史及輸入框可用 | 9151 / 6178 / 5266 | 4099 / 4047 / 6295 | 6178 → 4099，減少 33.6% |
| 快取會話重開 | 2098 / 2258 / 2254 | 787 / 1108 / 1846 | 2254 → 1108，減少 50.8% |

加入 DEV 清理後最終三次複測（重新整理/重開 ms）：**5570/1459、5324/1336、5143/1414**。不是交替對照，不能與舊資料拼接計算最終改善百分比。仍有數秒延遲及小樣本、其他專案負載限制。首屏輪次錨點 16 → 12，全部歷史仍可存取，末尾距離小於 4 px。

交替計時保存於 `controlled-failure.json`，後續短歷史 5 秒等待逾時，稍後確認內容出現；整次執行不是 E2E PASS。先前定位屬性不存在、誤計隱藏 loading 的腳本錯誤已修正。與型別檢查重疊的計時未列入表格。僅 memo/去重捲動的中間候選重新整理中位數 4716 → 5138 ms，未當作改善。

## 記憶體

修復前連續重開 60 次、不重新整理並 GC，原生堆 7.68 → 45.80 MB，閒置 15 秒仍 45.49 MB；JS 約 92–94 MB，監聽器 601 → 732。後續導覽/搜尋累積約 31.8 萬條效能記錄。

| 修復後次數 | JS 堆 MB | 原生堆 MB | DOM | 監聽器 | measure |
| --- | --- | --- | --- | --- | --- |
| 0 | 92.95 | 8.88 | 855 | 597 | 10357 |
| 20 | 94.35 | 9.35 | 855 | 597 | 11238 |
| 40 | 93.45 | 8.43 | 852 | 593 | 10436 |
| 60 | 95.29 | 9.19 | 852 | 599 | 10858 |
| 閒置 15 秒 | 95.55 | 8.34 | 853 | 597 | 未另採樣 |

原生堆是 Chromium embedderHeapUsedSize，不是程序 RSS。有限循環不能證明多日或所有長任務零洩漏；完整歷史搜尋仍會展開更多內容。

## 驗證與交付

已有 Node 24.20.0，cwd `ui/desktop`：

- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx`：退出 0，134 通過。
- `node ../node_modules/typescript/bin/tsc --noEmit`：退出 0。
- `node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ProgressiveMessageList.test.tsx --max-warnings 0`：退出 0。

初版兩項回歸失敗已修正：保留遮罩下捲動，測試採穩定 Intl provider；未放寬捲動斷言。沒有 Rust 修改、模型消費或重跑舊評測。證據在 `.local/performance-render-20261201/`，保留且不提交。交付工作區及開發入口驗收，未交付安裝包。

最終在倉庫 cwd 執行 `node .local/performance-render-20261201/accept-delivery.cjs`，退出 **0**。真實 Electron 三次重新整理/重開、60 次連續重開、長歷史定位及搜尋開關通過；短歷史首屏 6 輪、上捲後 30 輪，首條問題定位及首條答覆搜尋匹配通過。pageerror 0、無模型呼叫。證據：`delivery-results.json`、`delivery-retention.json`、`short-acceptance.json`；產品來源雜湊與記錄一致。

相關 `git diff --check` 退出 0。兩次預覽收據均為 stopped、桌面退出 0，視窗及後端正常關閉。repoRoot 為本工作區；未修改的 runtime 雜湊為 `c21868b4b308a7dbcda24d5215ed64b7222b7d3975a4e1ba1d4f043e532b46a1`。

## 最終 SHA256

- `BaseChat.tsx`: `d797d3211c8318258feaeb6ecb463ed04319aca04a170b5fa6958022b3f7eb27`
- `ProgressiveMessageList.tsx`: `893f2a3a77c4ae71644f6fca87607c0e25df05202a1d5c99b10bddbc1864a259`
- `ProgressiveMessageList.test.tsx`: `46558acde7ccc3a85c874114d7447b364df2e224672c5a4998ec454a3e8041a2`
