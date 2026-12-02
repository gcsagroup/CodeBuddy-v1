# 啟動、會話載入、任務耗時與 Token：最終續驗

2026-12-01 · D:\CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb + dirty

本批實作與相關驗收完成；重新整理及所有任務穩定降低 Token/耗時尚未完成。未新建分支、安裝依賴、提交、推送或覆蓋既有安裝，保留其他未提交修改。三組新模型實驗獨立保存，不覆蓋或重跑歷史 600 次評測。

## 實際修改及職責

- 保留官方 /models 子入口。單獨導入及並行啟動的兩批桌面對照沒有實質效益，並行啟動已撤回，原始資料保留。最終既有 SDK 計量補丁仍使用原生序列化，但 HTTP 客戶端延至真正的串流請求建立時載入；請求、預算、權限與就緒條件不變。
- `tool-discovery.mjs` 在實際檔案工具成功後提供已允許的工具組，驗證技能提供檢查工具；保留權限、角色、16 項上限與回合重置，不從自由文字推斷授權。
- 縮短驗證技能與目錄說明，重用目前產物仍有效的驗證回執；保留必要檢查和真實產品驗收，提供三語文件。
- 依使用者批准的 A 方案，由原生 API Session owner 保留 create/resume/fork 句柄，既有刪除 journal 負責重試。子任務 owner 使用既有 materializations 保護準備期、活動工作、排隊輸入和 jobs，再呼叫原生 drain/dispose；不替換核心執行迴圈或改變 ACP、權限及歷史語義。
- `driver.mjs` 清理完成的配置鏈與已釋放會話計量引用；`server.mjs` 補上懶載入代理的空閒檢查；`compat.mjs` 將異步準備期間的刪除歸回會話 owner。
- 新增 `runtime/tests/native-session-release.test.mjs`，更新刪除與工具發現回歸；版本、SHA、撤除邊界與權威地圖同步維護。

## 真實桌面計時

同一目前構建，僅在本地測試產物中暫時恢復舊 SDK 導入及 HTTP 客戶端提前載入 作為前組，每次結束均以雜湊校驗恢復，兩組皆無執行期 hook。以前後、後前、前後交替，六次均用獨立 profile。未清除作業系統快取，不代表統計顯著性。本批啟動前組 3.77–6.32 秒，後組 3.84–4.03 秒，中位數 4.95→3.97 秒；前組波動大，單對亦有退化。重新整理均值 3.37→3.50 秒，尚未改善。最初 NODE_OPTIONS 對照被 Electron 忽略，保留但排除於統計；完整樣本見 desktop-comparison.json。

| 指標 | 前均值 ms | 後均值 ms | 變化 |
| --- | ---: | ---: | ---: |
| 啟動至歷史入口 | 5,012.21 | 3,947.87 | -21.24% |
| 首次開啟 2514 則訊息 | 3,599.19 | 3,393.91 | -5.7% |
| 再次開啟會話 | 684.41 | 597.33 | -12.72% |
| 重新整理恢復 | 3,369.71 | 3,496.09 | 3.75% |

## 真實原模型對照

deepseek-v4.1-flash:1017；真實 ACP、桌面預設主 Agent、workspace-write、max/32000；計時為 session/prompt 完成，不含啟動、會話建立與獨立結果檢查。六次均通過獨立結果檢查。包括輔助標題，使用服務端原始 usage，快取輸入未重複計算。每題每版僅一次，網路、抽樣與服務端快取仍有變動；程式修復單項 Token 增加 6.93%，不宣稱每個任務都節省。 三組資料收集於最終 HTTP 客戶端延遲載入修改之前；追加首任務對照另列，不混合不同控制變因宣稱穩定效益。

| 任務 | Token 前→後 | 耗時秒 前→後 | Token 變化 |
| --- | ---: | ---: | ---: |
| JSON 彙總 | 40,668 → 27,153 | 17.38 → 10.69 | -33.23% |
| 程式修復 | 39,818 → 42,579 | 18.53 → 12.55 | 6.93% |
| 文字回執彙總 | 57,386 → 32,777 | 26.51 → 23.1 | -42.88% |
| 三組合計 | 137,872 → 102,509 | 62.42 → 46.35 | -25.65% |

三組合計: requests 21 → 17; elapsed -25.76%.

## 最終客戶端載入：追加原模型首任務對照

兩次結果均正確，但後組多兩個工具回合：把 2.0 改寫成 2，再讀回檔案。首次主請求 request_sent 為 24→150 ms（+126 ms）；不能把整題差異全部歸因於載入，單對樣本亦無法排除其他波動。保留實際退化，不重試挑選成績；尚未證實所有任務穩定節省 Token 與耗時。

Token: 27,505 → 43,471 (58.05%); seconds: 9.1 → 16.67 (83.16%); requests: 5 → 7.

## 穩定性與記憶體

真實 ACP 刪除 30 個會話後，原生 Agent 殘留由 30 降至 0，產品列表和清理佇列亦歸零。120 輪大歷史生成、釋放、磁碟恢復及再次釋放，註冊表只保留故意留下的 1 個對照會話；第 20/120 輪 GC 堆為 67,174,000/66,691,104 B。另有大型原生工具回執、fork、活動根任務/子任務/job、準備期、真實 ACP 准入、重複釋放及歷史恢復回歸。

目前候選桌面連續重開 80 次並閒置 15 秒，10 個已識別 IPC 事件在第 20 次和最終快照均各 1 個監聽器，無頁面錯誤或 MaxListeners 警告。第 20 至 80 次 GC 堆增加約 1.23 MB，主要增加於 V8 code 項目，並非完全不增長。有限循環不代表多日、所有長任務或所有資源永不洩漏；未再執行真實長模型任務。

GC heap (B): first 56,919,488, cycle20 58,104,028, cycle80 59,335,352, idle 59,332,548.

## 命令及驗收

集中後端門禁 85/85；代理轉發修正後受影響套件 25/25；大型工具回執補充後原生套件 5/5，皆退出 0。最終啟動、退出、原生回收與整合 29/29、排程 21/21，退出 0；損壞 journal 仍釋放 profile 鎖並可重新啟動。集合重疊，不相加計數。前端 21 個相關來源/測試檔案與上一批 SHA 相同，重用有效元件與型別檢查回執，不冒稱重跑前端全套。 最終啟動/退出/原生回收/整合 29/29。SDK 73 項首次 72/73；新測試誤將 JSON 省略的 undefined 欄位視為差異，依 wire JSON 修正夾具後相關合同 4/4、退出 0，其餘 69 項回執有效。

真實 Electron 六次計時、無 hook 的 80 次重開、工作區缺失/重試、永久刪除/重新整理/持久化與保留工作區檔案均通過。保留場景的 2514 則訊息與 3125 條更新逐項相同；原客戶執行 journal 缺失，未證明舊 checkpoint 恢復。截圖、日誌和 GC 快照保留，測試視窗已關閉；腳本會結束自身殘留背景程序，這不作為優雅退出證明，退出語義另有回歸。桌面驗收沒有模型請求。

Node 24.20.0; commands (exit 0 unless explicitly noted):

```text
node --test runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs # initial 72/73; fixture-only correction below
node --test runtime/harness/test/request-fit-contract.test.mjs # 4/4, exit 0
node .local/performance-next-20261201/model-client-acp.mjs <before|after> json-summary live
node --test runtime/harness/test/native-schedule.test.mjs runtime/harness/test/native-schedule-pause.test.mjs runtime/tests/schedules.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/server-shutdown.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/native-delegation.test.mjs runtime/tests/cancelled-subagent-retest.test.mjs runtime/tests/session-lifecycle.test.mjs runtime/tests/harness-integration.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/tests/model-catalog-connections.test.mjs runtime/tests/model-thinking-preferences.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs
node --expose-gc --test --test-name-pattern="native owner releases" .local/performance-next-20261201/native-history-soak.mjs
node .local/performance-next-20261201/model-acp.mjs <before|after> <json-summary|code-repair|media-receipts> live
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-next-20261201/packaged-acceptance.cjs <lazy-before-N|lazy-after-N> normal 2 1 none <before|after>
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-soak normal 80 1 heap native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-missing missing 2 1 none native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-delete normal 2 1 none native delete
```

## 來源及交付

- sourceDigest: `587a8023edf6fc231d9953d433db84a34044506013ceb333d045ce301f4059dd`
- app.asar SHA256: `01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`
- installer SHA256: `df4e5350f30e5eb93b98d5ff82fdbfad91007a3756d0334147b8ed23ef1b869c`
- candidate: `D:\CodeBuddy-v1\ui\desktop\out\CodeBuddy-win32-x64`
- evidence: `.local/performance-next-20261201/final-receipt.json`, `model-comparison.json`, `desktop-comparison.json`, `heap-final-receipt.json`, `native-distribution-receipt.json`
- backend logs: `final-gate-85.log`, `acp-release-final.log`, `native-release-with-tool.log`, `native-history-soak.log`, `deleted-retention-final.log`

僅驗收 Windows 目前來源候選；未做安裝升級、其他平台或多日壓力驗證。SDK 升級須重新審核版本鎖定補丁。既有安裝未替換，舊安裝不會自動獲得修改。

自動審查拒絕刪除已取消的暫存構建目錄，只回覆 blocked by policy；未換方式繞過。中間暫存目錄、測試證據和候選產物仍保留。
