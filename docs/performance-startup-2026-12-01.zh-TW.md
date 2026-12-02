# 效能與穩定性持續最佳化 — 2026-12-01

本輪已實作並驗收，整體目標仍未全部達標。兩組模型各做一次前後對照，產物均正確，但程式修復任務耗時增加，仍有重複驗證，不能宣稱普遍提速或改寫原600次評測。

Revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`; dirty `main`, `D:/CodeBuddy-v1`. Runtime digest `403a61e1e230a0e1028b51d12fb77cf21f052538e7642d5ec33da350d01cf571`; ASAR `329f9bcfc19c8d0882a5054e0029f89f9429bcb98dc6f27904fee8d80093d410`. [Installer](../ui/desktop/out/make/inno.windows/x64/build-S1HxQk/CodeBuddy-Setup.exe).

BaseChat 在目標訊息清單提交後，由既有布局階段定位末尾、解除遮罩，移除連續兩幀等待。原紀錄出現 DOM 提交後約2秒延遲；回歸測試暫停動畫幀，仍需等待真實清單提交，並保留工作區重驗、對話隔離與手動閱讀邊界。[React 官方說明](https://react.dev/reference/react/useLayoutEffect)支持繪製前完成布局，不新增執行或權限 owner。配方、遷移、匯入與排程的產品 YAML/Nunjucks 解析器延後至首次使用，原安全校驗保留。五組交替本機服務啟動均值1708.84 →1628.92 ms（-4.7%）；實際暫存包的首次使用、YAML 往返及危險模板拒絕均通過。主 Agent 指引減少無依據預查、重跑與等價格式重寫，保持預設極致努力。

| 指標 / Metric | Before (ms, all rounds) | After (ms, all rounds) | Median before → after |
|---|---|---|---|
| 啟動 / Startup | 3810, 2831, 3716 | 4890, 2600, 2782 | 3716 → 2782 |
| 首次開啟 / Open | 2580, 2621, 4339 | 3373, 2559, 2668 | 2621 → 2668 |
| 重開 / Reopen | 669, 483, 4218 | 774, 423, 474 | 669 → 474 |
| 重新整理 / Refresh | 2404, 2391, 2436 | 2574, 2465, 2506 | 2404 → 2506 |

三輪共用一個隔離 profile，第一輪和再次啟動分開保留，並非三次全新冷啟動。全部原始樣本保留、正常退出；對照是本輪之前的完整候選。DOM 提交至就緒中位數：161 → 104 ms (max 2006 → 134 ms)。

| Task | Time before → after (s) | Tokens before → after | Requests before → after |
|---|---|---|---|
| json-summary | 26.88 → 24.51 | 55,609 → 29,198 | 8 → 5 |
| code-repair | 18.94 → 23.37 | 56,309 → 51,691 | 8 → 8 |

原模型 deepseek-v4.1-flash:1017，主 Agent max/32000、標題512，真實 ACP 桌面主 Agent 設定。四次授權已用完、全部通過獨立產物檢查、沒有重跑。總 Token111,918 →80,889（-27.7%），總耗時45.82 →47.88秒（+4.5%）；快取 Token83,328 →48,256，不能據此宣稱費用下降。JSON 工具時間11.09 →5.84秒、模型時間15.11 →18.23秒；程式工具時間8.85 →11.96秒、模型時間9.27 →10.66秒。仍有等價格式重寫及末尾複查，不能全部歸因於網路。模型驗收經 ACP；桌面採用真實歷史與離線夾具，未追加模型任務。

相關回歸最終退出碼均為0：解析器等76項；啟動與匯入15項；啟動、回執與原生釋放16項；原生120次壓力測試5項；UI27+8項；型別檢查、目標lint及官方建置。初次UI34/35，錯誤狀態斷言改為等待非同步檢查結束，保留禁用與隱藏要求，受影響27項重跑通過。編輯中斷產生的重複宣告亦已修復重測。

真實桌面完成三輪計時、80輪載入（60次重開、20次刷新）、工作區缺失與重試、隔離對話刪除與重新開啟後持久化；2514條訊息完整。首次開啟、重開、刷新及壓力末輪的末尾定位均通過，無頁面錯誤或監聽器警告。壓力測試與安裝器壓縮並行，其耗時不作效能對比；計時於其後單獨執行。堆記錄：{"first": 57360280, "cycle20": 57015360, "cycle80": 59390448, "afterIdle": 59749676}；已識別IPC通道各一個監聽器。原生120輪後僅保留預設對照對話；第20輪68.89 MB、第120輪70.94 MB。5000次渲染與500次危險模板拒絕後約13.13 MB、24個模組。有限路徑未見持續累積，不保證多日或其他工具零洩漏。


```text
node --test runtime/tests/recipe-execution.test.mjs runtime/tests/library.test.mjs runtime/tests/library-compat-integration.test.mjs runtime/tests/schedules.test.mjs runtime/tests/legacy-migration.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/execution-receipts.test.mjs runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
node ui/node_modules/vitest/vitest.mjs run --root ui/desktop --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.files.test.tsx
# After fixing the asynchronous assertion, rerun the affected 27-test BaseChat target.
# cwd=ui/desktop:
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/BaseChat.readonly.test.tsx --max-warnings 0
# cwd=repository:
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-startup-20261201/desktop.cjs quiet-after normal 0 3 none after keep
node .local/performance-startup-20261201/desktop.cjs soak normal 80 1 heap after keep refresh
node .local/performance-startup-20261201/desktop.cjs missing missing 0 1 none after keep
node .local/performance-startup-20261201/desktop.cjs delete normal 0 1 none after delete
```


使用既有Node24.20.0；未安裝依賴或應用、未發布、提交或推送。較慢的主動編譯快取flush方案已撤回；正常退出本來可保存快取，舊強制結束夾具不構成產品缺陷證據。為納入載入修復曾停止一次未完成建置，未用其驗收。

本輪檔案，保留其他既有dirty變更：

- `runtime/harness/driver.mjs`
- `runtime/recipe-execution.mjs`
- `runtime/library.mjs`
- `runtime/schedules.mjs`
- `runtime/legacy-migration.mjs`
- `runtime/capability-import.mjs`
- `runtime/tests/harness-server-startup.test.mjs`
- `ui/desktop/src/components/BaseChat.tsx`
- `ui/desktop/src/components/BaseChat.readonly.test.tsx`

剩餘：啟動收益有限、任務耗時未穩定下降、模型仍可能多走步驟；新安裝工具掃描問題本輪維持暫停。原600次嘗試未改寫。驗收程序與視窗已關閉，必要證據與產物保留。

[完整機器回執 / Full receipts](../.local/performance-startup-20261201/final-comparison.json) · [原始碼與產物 / Source and artifact identity](../.local/performance-startup-20261201/artifact-identity.json) · [Heap checks](../.local/performance-startup-20261201/heap-final-receipt.json)

跨輪穩定性補充：上一輪最佳化後JSON為30,007 Token、程式為36,059 Token；本輪為29,198與51,691。不同時間的單次樣本不是嚴格因果對照，但本輪配對下降不等於跨輪穩定下降。提示調整保留為已測候選，尚未證明穩定降低成本或步驟。
