# CodeBuddy 效能退步複測

## 啟動

啟動前復原先前為每個有輸入佇列的對話各寫入一次完整歷史庫。現在合併為單次原子提交，並沿用暫停佇列、更新版本及標記不確定輸入的規則。交易草稿只包含佇列欄位，測試涵蓋磁碟寫入失敗後重新開啟與重試。

有 32 個已儲存佇列、16,274,615 位元組的歷史庫，服務啟動至本機介面可用的耗時為 **5.76→2.25、4.31→2.32、3.79→2.08 秒**。中位數 **4.31→2.25 秒**，恢復寫入次數 **32→1**，佇列欄位及歷史逐項相同。

空白檔案兩側均無佇列寫入，六組為 **1.90→2.43、1.80→1.78、1.62→2.13、1.58→1.49、1.60→1.82、1.64→1.59 秒**，中位數 **1.63→1.80 秒**。差異主要在原始碼載入與原生服務準備。空白檔案未通過非退步驗收，安裝版還缺少同源建置的配對。

## 對話載入

時間線只準備每輪實際顯示的提問和最後一則可見回覆。2,514 則訊息的獨立測試中位數 **73.61→0.87 毫秒**，20,000 則為 **609.76→7.24 毫秒**。40 組交替量測的摘要逐項相同。[摘要對照](D:/CodeBuddy-v1/.local/performance-balanced-20261202/timeline-compare.json)

真實 Windows Electron 使用同一份 2,514 則訊息的隔離檔案，固定後端及啟動參數，只切換時間線程式碼。R1 完成一組，R2 完成兩組反向排序，表中均為舊→新。

| 指標，秒 | R1 已完成組 | R2 第 1 組 | R2 第 2 組 |
| --- | ---: | ---: | ---: |
| 首頁渲染至可輸入 | 1.68→1.89 | 2.26→2.23 | 2.13→2.36 |
| 從歷史入口開啟 | 2.91→1.50 | 2.60→2.15 | 2.05→2.11 |
| 重新整理 | 3.39→3.07 | 3.54→3.56 | 3.84→3.39 |
| 重新開啟 | 1.18→1.06 | 2.01→1.75 | 1.24→1.71 |

R2 的中點為首頁 **2.19→2.30 秒**、開啟 **2.33→2.13 秒**、重新整理 **3.69→3.48 秒**、重開 **1.62→1.73 秒**。實際視窗能載入、重新整理、重開並定位末尾，首輪摘要正確，也能用鍵盤跳到第 125 輪。跳到首輪的一次測試在 40 秒逾時。現有程式碼會從目標輪次一路掛載到末尾，這條路徑仍有卡頓。[R2 完整測試](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-final.json)

## 任務耗時

技能清單每次使用前仍會檢查當前策略、檔案變更及真實路徑。使用目錄項目型別減少查詢，並以各批最多 8 個檔案的上限並行。144 項清單的掃描時間中位數 **47.58→14.24 ms**，P95 **63.09→17.77 ms**，完整輸出雜湊相同。

真實 Harness 使用本機可控模型介面，固定 21 次主請求及 160 次成功讀取。144 項清單的掃描累計時間中位數 **2.26→0.82 秒**。整段任務四組為 **9.15→8.65、7.15→8.96、7.19→6.64、5.39→5.57 秒**，中位數 **7.17→7.64 秒**。無技能項目的三組為 **6.63→6.09、4.44→4.63、4.18→4.24 秒**，中位數 **4.44→4.63 秒**。慢樣本主要增加在兩次模型請求之間。這段包含原生工具執行、回執保存及下一次請求組裝，現有證據尚不能細分。

## 長時間運行

串流顯示只保留目前輪次已處理的緊急通知 ID。相同通知 ID 可在下一輪即時顯示，卸載後沒有動畫計時器殘留。輸入佇列在最後一個操作結束時釋出串列佇列引用，涵蓋錯誤與並行排序，128 個會話輪詢後無快照引用殘留。原生隔離壓測執行 **512 輪、480 次工具呼叫與 573 次本機模型請求**，重開恢復 **5,129 筆原生事件**。空閒時執行、審批、回執和子任務關聯皆為 0，最後一輪的回呼可回收。強制 GC 後 JS 堆從 **47.13 MiB** 增至 **68.62 MiB**，空閒時量得 **68.60 MiB**。多日與多視窗情境尚缺驗收。[壓測資料](D:/CodeBuddy-v1/.local/performance-balanced-20261202/extended-after.json)

## 實際 Token

先前兩組高耗用 JSON 主請求數為 **4→8** 與 **4→7**，總 Token **27,359→60,025** 與 **27,639→52,706**。其中一組的首條系統指引由 4,172 縮為 3,677 字元，仍有額外預查、前後不一致的驗證結果、再次驗證及讀回。額外請求攜帶前文與工具結果，抵銷了指引長度的節省。

另一次程式碼修復的主請求數均為 7，總 Token **56,309→51,691**，快取命中的輸入 **43,008→32,512**，未命中輸入 **11,421→17,294**。網關帳單未取得。本輪付費模型請求為 0，160 工具對照的本機請求位元組相同。現行版本的實際 Token 節省與多餘步驟仍未驗收。[高耗用對照](D:/CodeBuddy-v1/docs/performance-rounds-2026-12-01.zh-TW.md) · [用量回執](D:/CodeBuddy-v1/.local/performance-balanced-20261202/model-audit.json) · [DeepSeek 上下文快取](https://api-docs.deepseek.com/guides/kv_cache/)

## 建置與驗收

`D:\CodeBuddy-v1`，`main`，HEAD `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，保留既有未提交變更。Node 24.20.0，官方啟動器啟動的本機預覽。本輪變更未提交及推送。

後端回歸 **69/69**、桌面元件 **118/118**，調整通知集合初始化後的兩個目標 **18/18**，TypeScript 型別檢查及 ESLint 最終均退出 0。舊版在 128 個額外會話的輪詢與並行測試後保留 **129** 個已完成佇列引用，新版為 **0**。本機原生壓測及最終真實預覽流程均退出 0。最終預覽執行時雜湊 `83fcf830e7f03330cdd303bb3cd7bd6efdc44724fb9da6c043c4d74848b9faa0` 與目前原始碼一致。[桌面驗收](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-accepted.json) · [後端測試](D:/CodeBuddy-v1/.local/performance-balanced-20261202/runtime-tests-checked.log)

[完整命令與證據](D:/CodeBuddy-v1/docs/performance-regressions-2026-12-02.zh-CN.md)

## 長對話跳轉與工具回執複驗

在原工作區 main 的未提交原始碼上實作，提交為 77db4b63cb9bdef191d3ba9bb60142bf36373adb。保留兩處修改。時間線保留每輪錨點，只在目標、末尾及進入可視區時掛載正文。搜尋會暫時展開正文，結束後釋放僅因搜尋展開的內容。工具回執透過原生、受角色限制的登錄表取得名稱，需要參數時仍取正式 schema。權限與可見性逐事件查詢。

舊桌面在 40 秒內未完成第一輪跳轉。相同的 2,514 則訊息、126 輪對話，三個新視窗跳至首輪分別為 1.04、0.88、0.98 秒。第一窗先造訪近期輪次，另兩窗直接跳至首輪。最終視窗在首輪、中段、末輪間往返十次，逐次核對可視錨點及正文。掛載的訊息節點為 34、74、94，之後七次維持 94。首開、重新整理及重開均距底部不足 1 像素。最終預覽啟動 32.79 秒，首開、重新整理、重開為 2.87、3.26、1.63 秒。初次驗收腳本因中文選單編碼錯誤卡在入口，失敗紀錄已保存。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-navigation-final.json) · [40 s](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-confirm.json)

每組以真實原生工具讀取 160 個檔案，使用 21 次可控本機主請求。空技能目錄為 4.19→3.87、3.95→3.67 秒，144 項目錄為 4.36→4.26、4.10→3.74 秒。全量工具 schema 快照呼叫均為 564→63。逐次請求長度與獨立回執數對齊。此測試沒有付費推論。 [AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-task.mjs)

### 未採用的實驗

全新設定檔只驗證預設工具，少讀 5,457,408 位元組的程式，四組服務就緒耗時為 1.51→1.64、1.56→1.49、1.63→1.74、1.59→1.54 秒。同步開始載入翻譯及應用程式的另一候選，三組可輸入時間為 1.65→1.87、1.73→1.58、1.61→1.58 秒，重新整理為 3.16→2.65、2.78→2.52、2.54→2.68 秒。兩項均已還原。 [Electron AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-renderer-start.json)

原模型 JSON 實驗使用 max、32,000 輸出上限，順序為舊→候選、候選→舊。僅變更內建預設指引的檢查範圍，四個隔離工作區的產物均通過精確鍵值檢查。兩輪候選均再次讀取 summary.json。第二組主請求累計網路耗時 7.42→9.75 秒，未命中快取輸入 1,678→8,137 Token。未取得帳單。候選只保留在實驗目錄。12 月 1 日較早基線為 27,359 及 27,639 Token，跨日期與版本。 [ACP](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/comparison.json)

| 組別 | 主請求 | 全部 Token | 耗時（秒） |
| --- | --- | --- | --- |
| 1 | 7→4 | 50,826→27,965 | 17.47→12.15 |
| 2 | 4→4 | 27,152→27,304 | 11.37→13.62 |

512 輪、480 次工具呼叫、573 次本機模型請求，重開還原全部 5,129 條事件。活動執行、核准、回執、子任務引用均為 0，最後回呼已釋放。保留歷史時強制 GC 的 JS 堆為 47.13→68.64 MiB，閒置為 68.61 MiB。多日、多視窗及持續瀏覽不同輪次的記憶體上界仍待驗證。 [512](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-registry-soak-after.json)

### 命令及交付

使用既有 Node 24.20.0。最終 Windows Electron 預覽正常結束，無頁面錯誤。修改在本機，未提交、推送、發布或重跑原評測。

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs runtime/harness/test/skill-discovery.test.mjs` — 37/37. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-tests-final.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 74/74. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-ui-final.log)
- `node ../node_modules/typescript/bin/tsc --noEmit`, ESLint `--max-warnings 0` — 0.
- `node --expose-gc .local/performance-balanced-20261202/registry-soak.mjs after --soak` — 0.
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs navigation-final` — 0.
- `node .local/performance-json-navigation-20261202/run.cjs` — 4/4. [Exit codes](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/run-exits.json)

SHA-256 · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91` · tool-discovery `2c4426d82eb4b65a25d2f5ef3b1c1d4d720f73edbdbfe03352ff02769ba2698e` · Electron runtime `4519670946d4aef0926f9cf4ddac7ba181e82177aee86002aaab8c29e4ef3f59`.
