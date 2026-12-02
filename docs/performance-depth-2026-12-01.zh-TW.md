# 深度效能與長任務穩定性驗收

工作目錄 D:\CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，加既有及本批未提交修改。不新建分支、不安裝依賴、不推送、不變更現有安裝。證據：.local/performance-depth-20261201。舊候選與舊進程不能驗證本批變更。

## 實際修正

- 真實桌面 RPC 顯示反覆呼叫 config/extensions/add。設定相同雖返回 false，仍複製並寫入整份狀態。RuntimeSettings 現在使用既有分欄位交易與 skipUnchanged；聊天安裝仍在同一原子交易包含 sessions，不改持久化與權限所有權。
- 通知快照捕獲不可變訊息版本，讀取 messages 時才產生獨立陣列；回放不再為無人讀取的回執配置副本。延遲讀取仍與後續串流及刪除隔離。
- 在原渲染程序 Map 中淘汰最久未用、無訂閱且空閒的歷史：保留八個舊空閒項及當前寫入項，舊空閒訊息總數上限 20000。執行、載入、權限/輸入/取消等待、工作區待確認與有訂閱的會話保留。磁碟歷史不刪除，重新開啟沿用既有載入流程。
- sharp 改為首次實際分析圖片時載入，避免註冊工具就載入原生圖像庫；實際像素處理與驗證不變。
- 長圖上下文改為兩遍計數/投影，不再建立逐圖索引。保留最近八張圖片、原文、路徑及逐圖位置，縮短重複省略提示，仍說明原圖保留、非生成失敗、按需 read_image、不得重新生成。不刪正式歷史、不降低預算、不替換 Harness。

## 離線前後對照

| 項目 | 修改前 | 修改後 |
| --- | ---: | ---: |
| 同一 19 MB 狀態重複同步相同擴充 12 次 | 3524.48ms，12 次寫入 | 5.69ms，0 次寫入 |
| 2514 筆訊息完整回放，七輪中位數 | 1283.65ms | 402.51ms |
| 圖像工具註冊模組導入，五個新進程中位數 | 146.37ms | 17.80ms |
| 開啟 120 個各 600 筆訊息的空閒會話後保留項 | 120 | 9 |
| 強制 GC 後新增堆占用 | 75.09 MB | 6.09 MB |
| 已回收的舊快照物件 | 0/120 | 111/120 |

歷史內容及摘要相等，模組導入數字不等於整體啟動。另完成十二輪、每輪 2000 筆訊息建立/釋放，修改後 GC 堆約 118.98–119.04 MB，未見同規模重複操作造成的持續增長。有限壓測不代表多日絕無洩漏；執行中的大任務仍保留必要歷史，不作破壞內容的硬截斷。

基線只在隔離測試中選取，沒有回寫或切換工作區。最終回放對照使用 replay-before-controlled.log、replay-before.json、replay-after.json。初次本地基準腳本語法錯誤已修正，未觸及產品或模型。

## 驗證

使用既有 Node 24.20.0；完整命令見簡體版。後端設定、擴充交易、聊天安裝、能力匯入、啟動、圖片上下文及真實圖片處理 39/39，退出 0；前端適配、存儲與控制器 176/176，退出 0。新增測試的 Array.at 不符合當前 target，改為索引後 TypeScript 通過。定向 ESLint 及 diff 空白檢查通過。記憶體 before/after 各 1/1，包含 GC 與 WeakRef 證據，不是計費模型長任務。

## 模型與產品驗收

使用者另行授權原評測模型三組對照。一般 JSON 及程式任務為無圖控制組；長圖組只驗證產生的文字回執，不能認證視覺能力。憑據只留在代理記憶體；不覆蓋先前三組或原 600 次嘗試。結果與最終候選產品驗收見下文。

## 新增真實模型對照

六次任務均通過獨立輸出檢查。實際返回模型 deepseek-v4.1-flash:1017，maxTokens=32000、reasoningEffort=max。僅 before 在記憶體載入修改前圖片投影；兩項無圖任務為波動對照，每項一對不能統計歸因。

| 任務 | 總 Token 前→後（包含快取讀取） | 秒數前→後 | 請求數 |
| --- | ---: | ---: | ---: |
| JSON 彙總 | 37837→38134 | 10.87→11.36 | 5→5 |
| 程式碼修復 | 57031→81872 | 14.59→20.29 | 7→9 |
| 文字圖片回執 | 78273→79692 | 15.39→18.72 | 6→7 |
| 合計 | 173141→199698（增加 15.34%） | 40.85→50.37（增加 23.31%） | 18→21 |

回執文字由 24937 降至 14953 位元組（減少 40.04%），兩邊請求均收到完整 64 個省略標記；讀取回執後的第一個請求，輸入加快取讀取由 12366 降至 10499 Token（減少 15.10%）。但 after 提前讀取尚未寫入的 summary.json，多一輪；程式碼對照亦額外載入驗證技能及執行命令。因此本輪**未證明任務總 Token 或耗時下降**。沒有加入單題字串規則、關閉驗證、降低推理預算或額外重試。六次授權任務已用完，獨立保存於 `.local/performance-depth-20261201/model-summary.json` 和 `model/`，不冒充原始 pass@1。

## 檔案與交付邊界

產品修改：`runtime/settings.mjs`、`runtime/harness/image-context.mjs`、`runtime/harness/skills/media-quality/inspect-image.mjs`、`ui/desktop/src/acp/chatSessionStore.ts`。回歸：`runtime/tests/extension-sync-latency.test.mjs`、`runtime/tests/image-context.test.mjs`、`ui/desktop/src/acp/__tests__/chatSessionStore.test.ts`。報告：`docs/performance-depth-2026-12-01.*.md`。其他既有 dirty 修改保留。

以既有 Node 24 執行 `node scripts/build-harness-windows.cjs --installer=inno`。原生分發驗收已通過會話建立、原生子程序、Office 載荷、程式碼導航、內建 MCP 發現與呼叫、隔離憑據保護與相容服務啟動。該回執的 `desktopInputVerified=false` 與後續真實桌面歷史互動驗收分開，不代表電腦控制全套驗收。

沒有覆蓋 D:\CodeBuddy 或 C:\Program Files\CodeBuddy，未提交或推送。上一輪無用建置目錄清理被自動審批以 `blocked by policy` 拒絕，未提供更具體原因；未繞過，舊目錄仍保留。有用的對照、profile 與建置證據保留備查。

## 首輪真實桌面驗收（後續發現 IPC 洩漏，非最終候選）

完整 Windows 建置退出 0，約 15 分鐘，包含資源複製/驗證、Electron 編譯/打包與安裝包壓縮，不是應用程式啟動時間。安裝包：`ui/desktop/out/make/inno.windows/x64/build-HbOY5D/CodeBuddy-Setup.exe`，305288672 位元組。sourceDigest：`4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`；app.asar SHA256：`5d853b0c0e4d526e386da2d85b9444df4c0ad67db8e46ab4819a26c8a5be646d`；安裝包 SHA256：`c5dde9cdf73d56b9da3a918e706aead77beb5ce43d4374b1cff762b96ed08566`。

以真實打包 Electron 視窗、Playwright/CDP 操作歷史、會話、重新整理及重試，沒有修改 DOM 偽造狀態。包內執行階段來源與目前原始碼一致。普通歷史兩輪及工作區缺失一輪通過，頁面錯誤為 0，程序已關閉，未呼叫模型。已查看截圖：歷史與輸入框正常；工作區缺失時正確提示不匹配，重試不會永久載入或執行舊歷史。

| 桌面指標（兩輪平均） | 前 ms | 後 ms | 變化 |
| --- | ---: | ---: | ---: |
| 程序啟動至歷史入口可見 | 4446.82 | 4418.80 | -0.63%，未證明明顯改善 |
| 開啟長會話至內容與輸入框可見 | 3945.68 | 3075.10 | -22.06% |
| 重開同一會話 | 771.21 | 675.25 | -12.44% |
| 重新整理並恢復 | 3943.79 | 3406.40 | -13.63% |

每輪恢復 2514 條訊息，虛擬化首屏顯示 16 回合，不能當作完整歷史數量。另各重開 8 次，GC 後堆增加約 1.04 MB、0.92 MB，不足以宣稱無洩漏，另做 80 次檢查。每版兩輪僅為本機探索性測量，不保證統計顯著性或冷啟動。整體啟動與任務總 Token/耗時仍未證明改善，不能宣稱全部目標達成。

`node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-final` 與 `node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-missing missing` 均退出 0。彙總見 `desktop-comparison.json`。本批未驗收全新安裝/升級安裝、多日模型任務或其他平台。

## 80 次重開揭露的 IPC 訂閱洩漏

首輪候選在 80 次重開後，GC 後堆從 57050652 增至 60460272 位元組。第 20 次、第 80 次及閒置 15 秒後的堆快照顯示 IpcRenderer._events 保留舊回呼：六項導航/寵物/初始訊息事件各由 41 增至 161 個監聽器，四項查找事件各由 21 增至 81 個。消費者用 off(channel, originalCallback) 跨 contextBridge 移除，無法可靠匹配已註冊代理；preload 其實已有關閉原代理的 disposer。舊回呼也可能造成事件重複執行。

已將 10 個元件的 22 處註冊/取消配對改用現有 disposer，不改公共 API、內容、權限或 owner。檔案位於 ui/desktop/src：App.tsx、contexts/ThemeContext.tsx、pets/{DesktopPet,PetSettings}.tsx、components/conversation/SearchView.tsx、components/ExtensionInstallModal.tsx、components/Layout/{AppLayout,NavigationContext,NavigationPanel}.tsx、components/ui/BackButton.tsx。

新增 App、SearchView 重複導航/活動對話切換與卸載回歸，mock 模擬代理身份及既有 disposer 合同。新測試的數量假設、mock 與 TypeScript 泛型錯誤已修正。AppLayout.panels 舊 Collapse navigation 斷言在隔離回退本批修改後仍失敗，僅更新測試為既有 Search conversations 入口的位置、唯一性與開啟搜尋視窗行為，2/2 通過，未改產品設計。最終 10 檔門禁為 103/104；重建期間一項啟動測試未等到 reactReady，打包結束後原樣單獨複測 1/1、退出 0（其他 32 個 App 用例已通過，該次過濾跳過）。受影響 104 個元件用例均有最終通過回執，不宣稱單次 104/104 或全倉庫通過。最終型別檢查及定向 ESLint 退出 0。

證據：packaged-soak、packaged-heap、heap-comparison.json、heap-retainers.json、ipc-before.log、ipc-after.log、ipc-corrected.log、layout-baseline.log、types-ipc-final.log、lint-ipc.log。依 README 原始碼變更後須完整重建新暫存目錄，首輪安裝包不代表本次修復驗收。

最終門禁：ipc-final.log（103/104，退出 1）、startup-retest.log（原失敗項 1/1，退出 0）、search-final.log（4/4）、layout-final.log（2/2）、types-delivery.log、lint-delivery.log。單次啟動測試失敗仍保留為穩定性觀察項，未確認為產品回歸。

## 最終候選與桌面結果

安裝包：`ui/desktop/out/make/inno.windows/x64/build-JJvcTY/CodeBuddy-Setup.exe`，305380771 位元組，建置退出 0。來源仍是 main@77db4b63cb9bdef191d3ba9bb60142bf36373adb 加 dirty 修改，未提交、推送或安裝。sourceDigest：`4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`；最終 app.asar SHA256：`01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`；安裝包 SHA256：`ad7d36f6a83853f87461dd92b19dd2975fa6976d744709198cd417c2a5b5ff2d`。均已重新計算驗證。

最終計時採用 packaged-delivery，雜湊讀取移至視窗關閉後，避免預熱 app.asar。較早 packaged-fixed 功能驗收通過，但不採用其預熱計時；證據保留。前程序於 03:51:22 UTC 關閉，正式計時於 03:51:27 UTC 開始，未交叉執行。

| 最終桌面指標（兩輪均值） | 前 ms | 最終 ms | 變化 |
| --- | ---: | ---: | ---: |
| 啟動至歷史入口 | 4446.82 | 4489.60 | +0.96%，未改善 |
| 開啟長會話 | 3945.68 | 3711.87 | -5.93% |
| 重開 | 771.21 | 738.32 | -4.26% |
| 重新整理恢復 | 3943.79 | 3539.98 | -10.24% |

這是本機小樣本，不保證普遍性能；不採用較好看的首輪數字，也不把局部回放提速 69% 當作整體介面提速。

真實 Electron 最終 80 次重開及閒置 15 秒後，六項導航/訊息事件與四項查找事件在第 20 次與最終快照皆各 **1 個監聽器**，舊版為 41→161、21→81。沒有 MaxListenersExceededWarning 或頁面錯誤。堆位元組：首輪 56935320、第 20 次 58094876、第 80 次 59301760、閒置後 59302196。剩餘增長主要為程式碼/編譯位元組陣列等分類，不代表全程序恆定記憶體或多日無其他洩漏；確認的是本次 IPC 強引用鏈消除及 120 會話快取回收邊界。

普通歷史、工作區缺失、80 次重開均退出 0，截圖已查看、視窗關閉、未呼叫模型。2514 條訊息對應 3125 條持久化更新與原始匯出投影逐項一致。夾具採新建 owner 權限記錄，原客戶原生執行 journal 未匯出，不宣稱歷史 checkpoint 恢復。

最終證據：final-receipt.json（37 個來源雜湊及持久化比較）、native-distribution-receipt.json、desktop-comparison-final.json、heap-final-receipt.json、packaged-fixed-heap/heap-comparison.json。六次模型任務均通過，但總 Token 增加 15.34%、耗時增加 23.31%；**整體啟動與任務 Token/耗時未證明改善，不宣稱全部性能目標完成**。未驗收多日任務、其他平台或安裝升級。

最終元件命令（ui/desktop）：
```text
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx src/components/conversation/SearchView.test.tsx src/components/ExtensionInstallModal.test.tsx src/components/Layout/AppLayout.test.ts src/components/Layout/AppLayout.panels.test.tsx src/components/Layout/NavigationPanel.test.tsx src/components/Layout/NavigationPanel.startup.test.tsx src/pets/DesktopPet.test.tsx src/pets/DesktopPet.composer.test.tsx src/pets/PetSettings.test.tsx
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx -t "mounts the window before model readiness"
```
倉庫根目錄：`node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-delivery`、`... packaged-fixed-missing missing`、`... packaged-fixed-heap normal 80 1 heap`、`node .local/performance-depth-20261201/assert-final-heaps.mjs`，均退出 0。104 個元件用例最終均有通過回執（含單項複測），與 39 項後端及 176 項會話測試分開記錄。
