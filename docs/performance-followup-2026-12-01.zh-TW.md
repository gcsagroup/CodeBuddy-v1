# 重新整理、任務步驟與穩定性優化驗收（2026-12-01）

本批局部修改已實作並驗收。重新整理、三個任務合計 Token 與耗時改善；啟動未改善，單項波動與重複讀回仍未完全消除，不能宣稱全部效能目標完成。

## 修改與依據

真實 Electron CPU 樣本確認歷史回放反覆掃描訊息及建立快照的成本。`ui/desktop/src/acp/adapter/shared.ts` 在既有適配器維護目前位置和 ID 索引，只複製變更訊息並隔離發布列表；`messages.ts` 普通追加保留來源陣列；`tools.ts` 重用身分查找；`gooseSessionNotifications.ts` 插入及合併後重建索引。`shared.test.ts` 覆蓋舊快照、長回放、身分變更、插入與刪除。不改協議、持久化、權限或官方執行循環。

`runtime/harness/driver.mjs` 僅替換既有 action-guidance，合併獨立讀取與相關驗證，按需求驗證並重用有效回執，沒有單題答案或關鍵字控制。文字增加 269 字元；節省來自減少往返。

## 桌面對照

同工作區與資料，前後各三輪，計時不與建置、模型或堆分析並行。不是交錯隨機試驗，順序與快取仍是變數。單位秒。2514 條訊息、3125 條投影更新、1219 條工具結果完整一致。

| Metric | Before mean / median | After mean / median | Mean change |
|---|---:|---:|---:|
| 啟動至歷史入口 | 3.803 / 3.800 | 3.850 / 3.829 | +1.2% |
| 首次開啟 | 3.809 / 3.437 | 3.102 / 3.299 | -18.6% |
| 再次開啟 | 0.707 / 0.735 | 0.578 / 0.574 | -18.2% |
| 完整重新整理 | 3.536 / 3.459 | 2.508 / 2.531 | -29.1% |

| Task | Token before → after | Seconds before → after | Requests before → after |
|---|---:|---:|---:|
| json-summary | 27,542 → 30,007 | 11.200 → 16.791 | 5 → 5 |
| code-repair | 91,696 → 36,059 | 34.087 → 17.349 | 12 → 6 |
| media-receipts | 41,985 → 32,665 | 16.479 → 10.534 | 6 → 5 |

## 實驗與驗收邊界

六次新授權原模型 ACP 任務全部通過；max/32000，標題512，B/A、A/B、B/A順序。合計 Token 161223→98731（-38.8%），耗時61.767→44.674秒（-27.7%），請求23→16（主請求20→13）。快取Token屬input子集。原600次未重跑。

JSON匯總反而增加9.0% Token、49.9%耗時；新樣本有額外存在性檢查且輸出較長。程式修復仍有額外proof位元組讀回。三組不足以證明普遍穩定改善；啟動未變快，本輪額度已用盡。

UI 13檔279項、runtime39項、原生釋放5項皆通過。型別檢查初次失敗，修復後及ESLint退出0。原生大歷史釋放120輪，GC堆第20輪68.84MB、第120輪68.17MB。桌面60次重開加20次完整刷新，第20輪56.99MB、第80輪59.69MB、空閒後59.85MB；仍增長約2.86MB，不能宣稱零洩漏。最終一份document，已識別IPC通道各一個監聽器。目錄失效、重試、刪除、刷新與9場景持久化一致性通過。

封裝曾被執行環境切換中斷，按README同暫存產物make-only接續成功，退出0。所有隔離窗口已關閉；必要時按所屬PID清理，不代表自然優雅退出。未驗收多日、macOS或真實模型長任務。

D:\CodeBuddy-v1，main，revision 77db4b63cb9bdef191d3ba9bb60142bf36373adb，保留既有dirty。未提交、推送、安裝或發布。正在使用的舊安裝版不含本批修改。完整證據位於`.local/performance-followup-20261201/`，逐輪資料comparison.json，六任務live/，授權帳本authorization/，final-receipt.json核對27檔及9場景。早期受其他檢查干擾的樣本僅診斷，不納入正式clean-before/after。離線回放219–408→37–93ms，非產品刷新總耗時。

Source digest: `3c0d9c1c2df6bffd471e6c87643780a1631a18974ed0570617849aaf9d7a6f3a`

App ASAR SHA256: `1b3fd75b851d6b24a0c2a45901318d91043a1fa2cfec12cbde77fc05066078c8`

Installer SHA256: `dce952cfc01acf61e1f58fc7e4fb402b25ef06a95d2035b1721d7ce78f1a7a9d`

[Candidate installer](../ui/desktop/out/make/inno.windows/x64/build-Jc4GLK/CodeBuddy-Setup.exe) · [Evidence](../.local/performance-followup-20261201/comparison.json)

```powershell
# Node 24.20.0; cwd D:\CodeBuddy-v1
node scripts/build-harness-windows.cjs --installer=inno
node scripts/build-harness-windows.cjs target/harness-package-1796107298312/harness-distribution --installer=inno --make-only
node --test runtime/harness/test/driver.test.mjs runtime/harness/test/tool-discovery.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
# cwd ui/desktop
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/messageUsage.test.ts src/acp/__tests__/gooseSessionNotifications.test.ts src/acp/__tests__/chatNotifications.test.ts src/acp/__tests__/chatSessionController.test.ts src/acp/__tests__/createWebSocketStream.test.ts src/acp/__tests__/sessions.loadConcurrency.test.ts
node ../node_modules/eslint/bin/eslint.js src/acp/adapter/shared.ts src/acp/adapter/shared.test.ts src/acp/adapter/messages.ts src/acp/adapter/tools.ts src/acp/adapter/gooseSessionNotifications.ts --max-warnings 0
```

Local acceptance: `desktop.cjs clean-after-{1,2,3} normal 0 1 none after`; `desktop.cjs soak normal 80 1 heap after keep refresh`; `run-models.ps1` (six one-shot tasks; do not rerun); `summarize.py`; `finalize.mjs`. All completed exit 0.
