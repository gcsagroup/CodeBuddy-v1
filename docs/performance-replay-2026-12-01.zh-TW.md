# 歷史載入效能優化與驗收（2026-12-01）

本輪修改已落在目前工作區，真實開發桌面的歷史重新整理及重新開啟中位數下降。**啟動、模型任務耗時和 Token 尚未全部達標；已安裝版本沒有更新。**

## 原始碼與修改

工作區 `D:\CodeBuddy-v1`，分支 `main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`。保留大量既有未提交修改，沒有建立分支、提交、推送、安裝依賴或替換安裝版。

- `ui/desktop/src/components/ElicitationDock.tsx`：沒有待回答問題時重用不可變的歷史陣列，避免未變更的歷史因新陣列而重新計算及渲染。
- `ui/desktop/src/components/ProgressiveMessageList.tsx`：使用 React memo；訊息、會話、權限、串流狀態與上下文變更仍會更新。
- `ui/desktop/src/components/BaseChat.tsx`：穩定會話物件、使用者訊息判斷、追加訊息與歷史 DOM 提交回呼；保留活動會話、載入狀態及會話身分檢查。

沒有裁剪歷史、增加全域歷史快取、修改模型提示詞、官方 Harness、事實 owner 或持久化規則。

## 真實桌面對比

在目前工作區透過 README 開發入口 `scripts/start-harness-preview.cjs` 啟動獨立 profile，回放 2514 條訊息、3125 條原始更新、約 19 MB。沒有送出模型任務，模型位址為不可用的本機位址。開發版絕對耗時不能直接與上一輪正式包比較。

同一桌面程序依 before / after / after / before / before / after 交替切換本輪三個檔案，最後恢復並核對候選原始碼。沒有開啟 DevTools Network 事件收集。電腦同時有其他專案活動，每組僅三次，不承諾統計顯著性。

| 項目 | 修改前各輪（ms） | 修改後各輪（ms） | 中位數 |
| --- | --- | --- | --- |
| 重新整理至歷史可見及可輸入 | 5005 / 5078 / 4388 | 4170 / 4903 / 3947 | 5005 → 4170，降低 16.7% |
| 快取會話重新開啟 | 2179 / 1304 / 1875 | 1135 / 2788 / 1123 | 1875 → 1135，降低 39.5% |

修改後最慢重新開啟仍為 2788 ms，慢於修改前所有樣本，波動尚未解決。六輪末尾捲動距離皆為 0。真實桌面完成開啟、重新開啟、重新整理、定位早期訊息及開啟／關閉搜尋，未記錄 pageerror。證據：`.local/performance-replay-20261201/preview-comparison-final.json`、`preview-acceptance.png`。

## 未採用試驗

既有正式包的受控 runtime 覆蓋試驗：WebSocket 壓縮重新整理 2325 / 2437 ms，未壓縮 2255 / 2231 ms，沒有收益，未合入產品。包內 `runtime/server.mjs` 已恢復，SHA256 與工作區一致。僅加 memo、尚未修正歷史陣列身分時，也未顯示可靠收益。初次導航腳本用了錯誤翻譯標籤而逾時，修正後通過，不列為產品缺陷。

CPU 採樣中 React 路徑累計約 620 ms，不足以證明整體載入根因。19 MB 中 rawOutput 約 11.9 MB；因完整回執合同保留，沒有直接刪欄位。

## 驗證

使用既有 Node 24.20.0，桌面檢查 cwd 為 `ui/desktop`，本機驗收腳本 cwd 為根目錄。

- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx src/components/useOrderedToolPresentation.test.tsx`：退出碼 1；144 通過，百張卡片用例超過原有 15 秒限制。
- 同一測試入口，`src/components/ProgressiveMessageList.test.tsx -t 'shows a hundred action labels'`：退出碼 0；1 通過，約 13.92 秒，未調高逾時。
- 同一測試入口，`src/components/BaseChat.readonly.test.tsx src/components/ElicitationDock.test.tsx`：退出碼 0；最終陣列重用版本 28 通過。
- `node ../node_modules/typescript/bin/tsc --noEmit`：退出碼 0。
- `node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ElicitationDock.tsx --max-warnings 0`：退出碼 0。
- `node .local/performance-replay-20261201/preview-accept-final.cjs`：退出碼 0；真實桌面六輪及導航／搜尋通過。

首次逾時記錄保留，不因重跑通過就推斷環境為唯一原因。重用既有相關回歸，最終循環驗收結果另列於下方。

## 範圍與交付

沒有新增啟動或付費模型對比。之前授權額度已用完，未重跑舊評測或額外消耗額度。Token、重複驗證、模型耗時和冷啟動仍未全部解決。PowerShell 執行前有編碼／版本探測，涉及沙箱及啟動編碼，沒有以不可靠快取繞過。

目前交付為已驗收工作區原始碼及開發入口建置，未重建安裝包、未替換安裝版。短期循環不等於多日零洩漏，舊版本穩定性結果不冒充本輪新測。驗收程序正常關閉，本機證據保留於 `.local`，不納入提交。

## 候選檔案 SHA256

- `BaseChat.tsx`: `819626efd2468b44661cbdec1bf352b4f8f109027173b6cc56a6deeb07db47e6`
- `ProgressiveMessageList.tsx`: `7752ace92f1a1d2c43008b8ed4395cda57a7a281bcfa13d0ce09e8def797b33d`
- `ElicitationDock.tsx`: `7cc9a5017638ec623842675b98deb7b63b6241f637655d2799598f7775381f64`

## 最終循環驗收補充

`node .local/performance-replay-20261201/preview-stability-accept.cjs` 退出碼 0；30 次重新開啟、10 次重新整理全部通過，末尾距離皆為 0，pageerror 為 0。第 20／40 次重新整理回收後 JS 堆為 91.31／92.12 MB，DOM 節點皆為 1481、監聽器皆為 625。第 10／30 次重新開啟的 JS 堆為 90.09／90.26 MB，監聽器為 636／640。這不是零洩漏證明；包含重新整理的循環不能替代連續多日或不重新整理的長任務驗證。

循環最慢重新整理為 **10350 ms**，長尾卡頓仍存在，不能與正式包冷啟動混為一談。原始資料：`.local/performance-replay-20261201/preview-stability-results.json`。兩次開發啟動收據皆為 `stopped`，桌面退出碼皆為 0，候選三個檔案與對比記錄的 SHA256 一致。
