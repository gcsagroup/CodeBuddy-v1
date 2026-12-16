# 技能工具匯入與影片、通話移除

2026-11-30。只實作原需求第 2、3 項及 Claude Code 相容，不合併智慧體。

[简体中文](capability-import-and-removal.zh-CN.md) · [English](capability-import-and-removal.en.md)

設定 → **匯入與匯出** → 掃描。可指定 Codex/Claude Code 根目錄、專案及額外技能目錄；檢視來源、衝突與相容性後勾選匯入。技能可複製或共用原目錄，保留相對參考資源；共用來源更新由既有目錄偵測，不回寫來源。新技能與 MCP 預設停用，分別到管理頁啟用；MCP 先檢查命令、位址、憑證及連線。匯入成功不代表連線或工具執行成功。

支援 Codex Home 的 skills、使用者/專案 `.agents/skills`、Codex `config.toml`；Claude `.claude/skills`、使用者 `.claude.json`、明確選取的專案條目及 `.mcp.json`。相容標準 `SKILL.md` 與基本 stdio/HTTP MCP、靜態環境變數及標頭、憑證變數引用、Codex 非空工具允許清單、啟動逾時 `startup_timeout_sec` 及工具逾時。變數須於 CodeBuddy 設定，不搬移登入會話。

掃描會檢查 Codex 已啟用且只有一個本機快取版本的外掛。可獨立執行的 MCP 設定可供選取。外掛技能說明與依賴 Codex 專用功能的服務會列為需要適配，可搜尋名稱查看原因。掃描會標明來源已停用的服務，並檢查明確指定的工作目錄和程式路徑。透過 PATH 尋找的指令、相依套件與登入權限仍須在工具箱測試。多個服務提供同名工具時，請核對傳回的工具與實際呼叫的服務名稱。

Claude 專用 hooks、fork context、agent/model/allowed-tools、動態命令與參數替換，以及 SSE、headers helper、命令參數變數及 deny list 等不可完整映射欄位標示需適配。舊 commands、雲端插件及內建工具不自動轉換。掃描不執行、不安裝、不登入。快照綁定連線、10 分鐘到期；匯入前核對來源，MCP 透過既有加密設定保存。同名不覆寫，重複登記不建立副本。複製遵循既有安全檔案樹規則，內部符號連結可能無法複製；MCP 不雙向同步，更新透過工具管理編輯。

移除右側「打電話」、主對話電話入口、即時通話專用頁面與服務，舊頁面選擇返回首頁。移除影片生成註冊、預設模型、模型發現及測試入口；保留語音輸入、朗讀、圖片生成、媒體庫及歷史影片，不刪除使用者媒體。

依據：[Codex 技能](https://learn.chatgpt.com/docs/build-skills)、[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)、[Claude 技能](https://code.claude.com/docs/en/skills)、[Claude MCP](https://code.claude.com/docs/en/mcp)。重用已有解析依賴，沒有新增依賴或複製外部實作。

驗證來源為 `D:\CodeBuddy-v1`、`main`、`77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加本批未提交變更。相關 Node/Vitest 測試覆蓋匯入、共享、加密、Library/Compat、介面與媒體；結果見 `.local/capability-*.log`。桌面以 `start-preview.ps1` 和 `.local/capability-import-acceptance/profile` 隔離資料驗收；未因此宣稱真實模型、付費服務或 macOS 通過。未提交或推送。

環境事件：初次 Corepack/pnpm 測試命令意外整理依賴並生成 SDK，發現後中止；下載數為 0，但依賴目錄有變動。沒有手動重裝或清理，後續執行既有 npm 測試腳本；生成原始碼沒有額外 Git 內容差異。

## 本輪最終驗收

後端相關 Node 測試 58 項通過（退出碼 0），包含真實 ACP 共享登記；前端相關 Vitest 25 項及先前工作面板/圖片設定 60 項通過，typecheck、定向 ESLint 通過。英文提取一致性與簡繁體校驗通過；全語言校驗仍因 13 種語言各缺少 4 個既有 sessionDraft 鍵失敗，已對照 HEAD 確認。

目前原始碼 Electron 已驗證 Codex 複製、Claude 共享、預設停用與啟用保存，Claude 啟用狀態重啟保留；HTTP MCP 匯入、清單展示與啟用保存通過。圖片設定沒有影片模型，工作區沒有打電話，主對話保留按住說話。MCP 測試連線一直等待，尚無成功回執，完整工具呼叫 E2E 未通過；真實模型、雲端、macOS、安裝包未驗收。

sourceHash：2f371df4895b9b066ffbd312b26f61b9743163f086e43e63b5627243a95eca18。證據在 .local/capability-import-acceptance/。未提交、推送。i18n:extract 內部再次觸發 pnpm 依賴整理，已中止，未自行重裝或恢復依賴。

## UI · 2026-11-30

介面參考更新：採用分類開關、匯入結果摘要及含數量的掃描詳情頁籤；個別選取與複製/共用方式收合顯示，新增目錄展開掃描位置設定。僅調整匯入介面，未擴大智慧體改造範圍。目前原始碼桌面已驗證分類批次匯入、結果摘要、目錄展開收合及詳情頁籤切換。

![Import categories reference](assets/agent-center-plan-2026-11-30/import-categories-reference.png)

![Import result reference](assets/agent-center-plan-2026-11-30/import-result-reference.png)

## 補充完整驗收 · 2026-11-30（取代前述待驗收結論）

範圍為本批第 2、3 項及相關回歸；Windows main / 77db4b63c 加未提交修改，sourceHash 407d5e8dac4b19679ea1e37952c9e9ac3013638c8f98c82b55a936a697fc3f4f。未打包、提交或推送。

Node 相關測試 79 項、ACP 全檔 30 項、媒體庫與朗讀 18 項通過；前端六個檔案 99 項通過，退出碼均為 0。typecheck、英文提取一致性與簡繁體校驗通過。其他語言既有 sessionDraft 缺鍵仍存在，不代表整個儲存庫全部門禁通過。

真實 Electron：Codex stdio 匯入後預設停用，測試連線成功（177 毫秒、1 個工具）；Claude HTTP 成功（36 毫秒、1 個工具）。無效位址顯示失敗，未儲存的測試修改已放棄。實際 Gemma 模型在專案會話 4493597b-123f-44b8-8d55-54e02290e482 載入兩個技能，透過 read 讀取複製技能參考檔與共享來源更新內容，並呼叫兩個 MCP 工具取得 CODEX_STDIO_VERIFIED_2648 和 ACCEPTANCE_MCP_VERIFIED_7319，原生回執及服務端記錄一致。主對話先前選錯本地讀檔工具的嘗試已停止，不算通過。

真實驗收發現媒體輪詢與取消仍引用已移除的影片工具，已修正 runtime/compat.mjs 為僅處理圖片，保留歷史影片檔，並新增 ACP 回歸。修復版重啟後無新增媒體輪詢錯誤。

證據位於 .local/capability-import-acceptance/，包括 final-real-model-evidence.json、工具 wire 記錄及連線/模型截圖。Windows 原始碼與本地受控 MCP 配合真實局域網模型通過，不代表 macOS、安裝包、第三方 OAuth/雲端服務驗收；未做真人錄音或聽感測試。

驗收收尾：已在隔離預覽中停用兩個測試 MCP、關閉輔助程序，保留驗收會話、記錄與最新版預覽供查看。

## 匯出技能與 MCP 工具設定

設定頁改名為「匯入與匯出」。掃描詳情下方提供「匯出內容」卡片，點擊「匯出…」選擇 ZIP 儲存位置；展開「選擇內容與瞭解更多」可分別選擇技能和 MCP。取消不產生檔案，儲存失敗會顯示錯誤。

匯出全域及已註冊共用技能（含附帶檔案）、已設定 MCP（含停用連線）；不含外掛內建技能、專案專屬技能、對話或登入狀態。同名技能使用獨立目錄。超過 32 MiB 或 4096 檔案明確拒絕；無法讀取的技能不會悄悄略過，技能內符號連結不打包。

ZIP 的 `skills/` 保存技能，`config.toml` 保存停用 MCP 設定，`manifest.json` 記錄內容及待填變數。環境變數和標頭值替換為變數引用，URL 查詢值替換為 `REPLACE_ME`。命令、參數、技能原文可能含敏感資訊，分享前請檢查；ZIP 未加密。不啟動 MCP 或修改來源。

重新匯入：解壓縮 ZIP，將 Codex Home 指向解壓縮目錄並掃描。補齊變數、URL 查詢值和機器路徑後啟用。保留工具白名單和逾時設定；無法保留限制則拒絕匯出。

使用既有鎖定 Harness 中的 fflate 0.8.3（MIT），無新增安裝。[ZIP API](https://github.com/101arrowz/fflate/blob/master/docs/functions/zip.md)。技能讀取仍由庫管理負責，MCP 由設定模組提供，桌面使用既有儲存介面。

### 本輪驗收（2026-11-30）

`main / 77db4b63` 加未提交修改，使用官方 `start-preview.ps1`。後端 `node --test runtime/tests/capability-import.test.mjs` 9 項、四個設定元件測試檔共 22 項、`npm run typecheck` 與語系編譯均退出碼 0。真實 Windows 桌面原生儲存成功：ZIP 5,253,188 位元組、184 檔案、6 技能、5 MCP；相對資源核對、解壓縮後 UI 掃描及原生取消儲存通過。未再次匯入或啟用連線。證據位於 `.local/capability-import-acceptance/export-evidence.json`。清理解壓縮驗收目錄被自動審批阻擋，目錄保留。未提交、推送、打包或驗收 macOS。

### 介面簡化（2026-11-30）

預設只顯示匯入、匯出兩個卡片。掃描位置與明細摺疊；沒有新內容時隱藏選擇列與零項匯入按鈕。匯出選項及說明按需展開，移除重複標題、掃描按鈕和裝飾邊框。僅調整前端。6 項元件測試通過，真實桌面掃描、空狀態、展開設定及匯出選擇驗收通過。
