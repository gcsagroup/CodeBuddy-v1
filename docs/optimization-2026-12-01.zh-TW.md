# 啟動、安裝器與執行效率優化（2026-12-01）

來源：`D:\CodeBuddy-v1`、`main`、revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，保留既有未提交變更；沒有切換工作區、提交、推送或發布。

## 變更與證據

- `scripts/installer/scope-page.iss`：互動子安裝器返回後恢復外層視窗，使 Inno 正常導覽並退出。修復前，成功子程序退出後外層停在隱藏的 wpReady 頁，10 秒後測試超時。[Inno 原始碼](https://github.com/jrsoftware/issrc/blob/main/Projects/Src/Setup.WizardForm.pas)對隱藏視窗強制保留該頁，早於 DisableReadyPage 判斷；實際 6.7.3 測試吻合。保留取消、重試、退出碼及靜默路徑。中間嘗試向隱藏按鈕發送點擊仍失敗，已撤銷。
- `ui/desktop/src/styles/main.css`：採用[官方明確來源機制](https://tailwindcss.com/docs/detecting-classes-in-source-files#disabling-automatic-detection) `source(none)`，只掃描 HTML 入口與 src，排除本地對話、日誌及測試資料。沒有變更工具鏈或清快取。
- `runtime/harness/driver.mjs`：精簡指引，鼓勵將可確定的本地計算、寫入及必要斷言合併在一個腳本；破壞性、互動性及依賴批准的步驟分開，復用有效回執。不改宿主裁決或官方 Harness 核心。
- 新增 `scripts/installer-exit.test.cjs` 與 `ui/desktop/scripts/renderer-style-sources.test.mjs`，覆蓋成功退出、失敗重試、安裝包釋放與樣式來源邊界。

核對使用者原 PID 1412、27304 的路徑、時間、父子關係與完成日誌後，僅結束殘留臨時安裝器，外層隨之退出。桌面安裝包由無法獨占讀取變為可讀，檔案仍保留，已安裝應用未變更。未宣稱刪除截圖中微信目錄的副本。此恢復見 `installer-recovery.json`。測試使用真實外層與無副作用子程序，並非完整產品安裝升級驗收。

## 量測

自動掃描 8609 個檔案，其中 `.local` 有 7129 個，候選類 82223；明確來源 1169 個檔案、本地檔案 0、候選 21374。自動→明確→明確→自動依序耗時 9053 / 571 / 517 / 1396 毫秒；磁碟快取不同，不宣稱固定倍數。

相同隔離 profile、官方 Electron 開發預覽入口，沒有模型呼叫：

| 秒 | 修改前 1 | 修改前 2 | 修改後 1 | 修改後 2 |
| --- | ---: | ---: | ---: | ---: |
| 啟動至可用 | 80.704 | 35.379 | 29.356 | 30.742 |
| 首開長會話 | 4.743 | 3.134 | 4.010 | 3.433 |
| 重新整理 | 4.731 | 4.419 | 4.465 | 3.879 |
| 再次開啟 | 1.728 | 1.946 | 1.082 | 0.995 |

首開並非每輪改善。只有各兩次，前測首輪波動大，未強制結束其他工作；不能把全部差值歸因於程式，也不能混同比較開發與安裝版啟動。

## 驗證狀態

證據 `.local/optimization-20261201/`。完整命令見[簡體報告](optimization-2026-12-01.zh-CN.md)。安裝器與樣式 11 項通過、退出 0；加入重試場景後單獨回歸通過、退出 0。Harness driver、原生會話釋放、會話刪除共 32 項通過、退出 0。ACP before/after dry-run 均退出 0，使用本地假模型，不是真實 Token 效果。

前後各兩輪桌面驗收退出 0。修改後另行真實互動可訪問 100 個唯一工具記錄、展開回執、收合再開，無頁面錯誤，預覽正常退出 0。受影響檔案 diff 檢查退出 0。此前 60 輪切換未見持續監聽器增長，本輪未改相關監聽器實作，復用有效證據，不能保證多日零洩漏。

## 真實模型對照：四次已完成

最終指引文字確定後，再跑 `node --test runtime/harness/test/driver.test.mjs`：19 項通過、退出 0；證據 `driver-final.log/.exit`。

真實 ACP／主 Agent 配置，模型 `deepseek-v4.1-flash:1017`，max 思考、32000 輸出上限。前後只替換本輪執行指引（489→439 位元組），不替換整個歷史 revision。四次產物檢查通過、退出 0，沒有重跑；授權額度已用完。原 600 次評測未重跑。證據 `comparison.json`、`model-run-exits.json` 與 `live/`。

| 任務 | 耗時前→後（秒） | 總 Token 前→後 | 主請求前→後 | 工具呼叫前→後 |
| --- | ---: | ---: | ---: | ---: |
| JSON 彙總 | 11.076→13.691 | 27218→28536 | 4→4 | 3→3 |
| 程式修復 | 26.365→15.642 | 50858→43785 | 7→6 | 6→5 |

總 Token 包含輔助標題請求的輸入與輸出；主請求不含標題。合計 Token 減少 7.4%、耗時減少 21.7%，但 JSON 耗時增加 23.6%、Token 增加 4.8%，仍未達標。每類只有一組，快取、服務延遲與模型取樣不同，不能宣稱穩定收益。

JSON 後版產生較長計算／寫入腳本，仍另行驗證。程式後版少一次目錄查詢，末次讀回卻仍重跑 Node 檢查；重複驗證尚未完全消除。不能加入單題字串特判或用回執強迫模型停止。兩組夾具均在倉庫 `.local`，繼承倉庫規則，結論不代表所有使用者工作區。

## 本地建置與打包應用驗收

`node scripts/build-harness-windows.cjs --installer=inno` 退出 0，使用現有 Node 24.20.0、Inno 與已驗證的 Electron 快取，沒有安裝／下載依賴。建置包含現有 dirty 工作區。

- 安裝包 `ui/desktop/out/make/inno.windows/x64/build-2UuI4N/CodeBuddy-Setup.exe`，305340477 位元組，版本 1.43.21。
- 安裝包 SHA256：`2e14853bc47d6458b2f7e87f6e9c522b686df0346bd8411d746f8b29a0e880f2`。
- app.asar SHA256：`2f587089d051469909914d0dacf34ea88e177aad04716dd90a8cb5ae0fbf4358`。
- 原始碼摘要：`5d2f01e64b81399916d0346aebed97b88580c0ffb0eb06c68b40cd839f61e63a`；關鍵執行時檔案雜湊與目前原始碼一致。

實際啟動此次打包的 CodeBuddy.exe，使用隔離 profile 與 2514 條訊息，不呼叫模型：

| 指標（秒） | 第 1 輪 | 第 2 輪 |
| --- | ---: | ---: |
| 啟動至歷史入口可見 | 5.086 | 4.070 |
| 首開長會話 | 3.763 | 3.239 |
| 再次開啟 | 0.539 | 0.413 |
| 重新整理恢復 | 3.904 | 3.419 |

沒有同口徑舊安裝包對照，不能與開發啟動相除宣稱加速倍數。每輪再開 12 次，無頁面錯誤／監聽器警告；首開後與末次 GC 堆分別 55344664→56566136、55348308→56492804 位元組。短期略有增長，不能保證多日零洩漏。證據 `packaged/packaged-acceptance.json`，腳本退出 0。

兩輪腳本的 `window.close()` 進入預期托盤保活，因此 `gracefulExit:false`，最後只清理測試自身 PID 樹，不視為正常退出通過。之後另行真實點擊原生「檔案→退出」，視窗消失且進程退出 0，沒有本輪打包應用殘留；證據 `quit-result.json`。未修改關閉到托盤規則。

未覆蓋真實安裝目錄，未做完整安裝／升級／解除安裝。原始碼、相關回歸、建置與隔離打包應用驗收已完成；JSON 效率、穩定消除重複驗證與多日記憶體驗證仍未完成。未提交、推送、發布；驗收應用已結束，保留證據供複核。

## 同日後續深查與第二批修改（尚未打包）

以上安裝包不含本節修改。相同 main/revision，保留 dirty；證據 `.local/optimization-followup-20261201/`，身分見 `source-identity.json`。

JSON 第二次腳本是必要驗證，第一段沒有斷言；不能刪除必要檢查換取速度。額外複雜度來自手寫 StringBuilder 序列化與未要求的鍵順序。原腳本在含引號、反斜線、中文、換行的分類名稱下產生非法 JSON，儘管執行退出成功；已有 ConvertTo-Json 加往返斷言的診斷對照通過。這是離線邊界重現，不是新模型成績。程式修復則在 Node 檢查通過、只新增 proof.txt 後重跑未改程式測試，確有重複；proof 檔案本身的驗證不必然多餘。未發現宿主強迫多跑驗證，現有回歸確認無額外審查模型或審查驅動重試。

本批修改 `runtime/harness/profile.mjs`、`driver.mjs`、`tool-discovery.mjs`、`test/tool-discovery.test.mjs`：瀏覽器流程隨可見 browser_control 載入，輔助視覺說明移入既有桌面回執段；保留通用同意／拒絕、不可用時詢問等規則。執行指引偏向直接工具、短命令、現成序列化器，新增報告不使未改程式測試失效；檔案候選提示不再強制先讀。沒有改權限 owner、協議、執行循環或自動完成條件。

`node --test runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/driver.test.mjs runtime/tests/agent-profile-harness.test.mjs`：42 項通過、退出 0；`node --test runtime/harness/test/mcp-vision.test.mjs`：9 項通過、退出 0。ACP／主 Agent 的本地腳本模型前後 read→write→pwsh 均產物通過、退出 0、4 次主請求。系統文字每次少 445 UTF-8 位元組（4130→3685，後續 4406→3961），完整請求少 435–437 位元組，路徑長度略有差異。這不是實際 Token／耗時降幅，也沒有證實模型步驟減少。邊界重現與 diff 檢查通過，舊結果未覆蓋。

第二批實作／自動驗證完成；真實模型效果、產品模型 E2E、新安裝包未完成。此前模型額度已用完，已另問 JSON 一組共兩次原模型對照授權，回覆前不執行。完整安裝升級、多日穩定性仍未驗收。
