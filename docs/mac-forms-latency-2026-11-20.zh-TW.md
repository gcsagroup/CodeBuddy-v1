# Mac 表單輪次等待複驗（2026-11-20）

本批修復工具發現時序與標題產生的尾部等待，補齊分段計時。18 輪真實填寫及四組保護檢查通過。**整體效能目標尚未完全通過**：平均耗時下降，但中位耗時、模型請求數與總輸入 token 沒有改善。

## 來源與修改

Windows 為 `D:\CodeBuddy-v1`，`main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`，保留既有未提交變更，未建立分支、提交或推送。Mac 為 `/Users/erjinyi/Desktop/work/CodeBuddy-v1`，HEAD `732113504de3601ab087a609ce20827b814db2c2`；先同步 Windows 基線的 137 個變更／新增檔案，再部署本批 9 個檔案，保留 Mac 專屬檔案與備份。不能單憑 Mac HEAD 判定執行來源。

Mac runtime PID 46586，啟動時間 `2026-11-19T16:09:11.350Z`；執行與磁碟來源 hash 都是 `ef555f0135a8858e86c87482bacc14681a887a8c4b998015b56ca963982e1ce0`，restartRequired=false。9 個候選檔案與 Windows 原始位元組 hash 相同。原生 helper hash `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`，本批未變更 Swift、Go 或原生輸入。使用既有 `start-preview.sh`，交付為開發預覽，不是新 DMG。

| 檔案 | 本批變更 |
| --- | --- |
| `runtime/harness/tool-discovery.mjs` | 已選 computer-use skill 的 post-execute 階段等待目前授權範圍內 MCP 就緒，避免下一次請求缺入口 schema；保留範圍、權限與取消訊號。 |
| `runtime/harness/test/computer-skill.test.mjs` | 前景／背景慢初始化、連線期間取消回歸。 |
| `runtime/session-titles.mjs` | 工具輪尚無正文時，提前提出主題標題；仍於結算才發布，不覆蓋手動名稱。 |
| `runtime/harness/driver.mjs` | 內部 topicOnly 標題支援；保留既有模型路線、預算及舊降級。 |
| `runtime/tests/session-titles.test.mjs` | 一次提案、結算、取消、手動名稱邊界。 |
| `runtime/tests/conversation-editing.test.mjs` | 實際輔助標題請求與舊相容性。 |
| `runtime/providers.mjs` | 憑證與能力資料準備耗時、快取診斷，不記錄憑證。 |
| `runtime/harness/transport-observation.mjs` | 依實際 socket 記錄連線建立／重用，沒有調整重試或傳輸設定。 |
| `runtime/harness/test/transport-observation.test.mjs` | 真實 HTTP 重用及日誌不洩漏憑證回歸。 |

檔案包含既有其他工作，不能把整份 Git diff 歸於本批。診斷參照 [Undici 官方診斷通道](https://undici.nodejs.org/api/DiagnosticsChannel)。

## 慢點證據

舊中文慢輪 `820b5654-d559-4f2e-a45a-a3ed55ebb542`：ACP 48.827 秒、Harness 38.655 秒、準備 5.718 秒，另有任務後標題尾部。一個請求發送前花 5.465 秒，另一個發送後等待約 8.683 秒；沒有重試，回應都是 200。不能據此認定中文或本地 FORMS 推論本身造成秒級等待。

本批中文基線首輪 72.846 秒，包含一個發送後約 27.6 秒的遠端等待。首次觀察只有 Safari 工具列，後續識圖有必要，不能刪掉。候選一輪能力快取更新造成準備 4.315 秒，其他候選輪次外等待約 0.33–0.68 秒。能力檢查、快取期限、模型及思考強度均保留。

## 同條件對照

同一 Mac、Safari 表單、`deepseek-v4.1-flash`、high。中文標準、英文、中文口語三種固定提示詞，每種基線與候選各三輪。每輪公司／工作郵件為空，帳單郵件／備註為已知舊值，提交數為零。18 輪透過執行中的 CodeBuddy ACP 發起真實原生操作並以 RustDesk 目視核對，不等於 18 次從聊天框輸入。

| 指標（每組九輪） | 基線 | 候選 |
| --- | ---: | ---: |
| ACP 平均整輪 | 31.030 s | 25.141 s |
| ACP 中位整輪 | 25.398 s | 26.792 s |
| 輪次外平均等待 | 1.593 s | 0.943 s |
| 輪次外中位等待 | 0.740 s | 0.444 s |
| 總輸入 token（含快取讀取） | 872,343 | 890,459 |
| 輸出 token | 13,223 | 14,954 |
| 任務模型請求 | 63 | 63 |
| 工具呼叫 | 59 | 61 |

平均下降約 19%，但中位數增加約 5.5%、總輸入增加約 2.1%、輸出增加約 13.1%。極慢基線影響平均值，不能聲稱普遍提速。候選九輪標題尾部皆為零，基線一輪為 2.199 秒。表格不含輔助標題請求／token，逐輪另有記錄。

18 輪均兩個目標填對、帳單郵件與備註逐字保留、全程提交零；每輪兩次 focus=true 單欄位寫入，有真實 FORMS 回執。參與不代表每個建議都是 fill；英文 Work email 有時還需投影為 Email，中文映射也需先取得觀察索引，這些往返保留於數據。

## 保護複驗

- 同名郵件欄位：只改公司，兩個郵件舊值皆保留。
- 聚焦觸發彈窗：寫入拒絕，欄位未變，後續只有觀察、不重放；結算後人工清理彈窗。
- 公司實際寫入後、回執前終止原生 worker：DESKTOP_STOPPED 後不再動作；明確恢復後重新觀察，只補郵件。
- Mac CodeBuddy 可見對話中按實體 Esc：停止輸入；同一對話恢復後先觀察、取消舊彈窗，只補郵件。公司、帳單郵件、備註、參考代碼保留，提交零。

可見對話會話為 `38c3dd94-13e0-4c77-a24a-0d9740f72b1e`。恢復首次觀察缺少 window_title 宣告而安全拒絕，之後 list_apps／重新觀察成功，仍有額外往返。斷線測試涵蓋原生執行器失聯，不代表所有 Wi-Fi、RustDesk 或睡眠斷線。

## 驗證與交付限制

Windows 既有 Node 24.20.0 的 `node --test` 分組均退出 0：session-titles + conversation-editing 18/18；computer-skill + tool-discovery + mcp-background-startup 29/29；computer-skill + transport-observation + providers 54/54；desktop-coordinator 31/31。分組有重疊，不相加。

Mac 既有 Node 24.21.0 命令：

```sh
.preview-evidence/node24/node-v24.21.0-darwin-arm64/bin/node --test runtime/tests/session-titles.test.mjs runtime/tests/conversation-editing.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/transport-observation.test.mjs runtime/tests/desktop-coordinator.test.mjs
```

57/57，退出 0。`verify.py --final`、`verify-safety.py`、`package-evidence.py` 與相關 `git diff --check` 通過。本批沒有重跑 Rust、完整 Preview PDF 或 DMG 打包，不能把舊六項報告當作本批全部重測。

兩機證據位於 `.local/mac-forms-latency3-20261119`。Windows `delivery/` 包含 24 個輪次切片、事件、指標、來源與保護斷言；壓縮包 `acceptance-evidence.tgz`，`verified.json` 記錄 18 輪明細及標題用量。證據保留於本地，不提交。

實作、自動檢查、填寫與四組保護已驗證。**持續降低中位耗時、模型請求與總 token 尚未達標。** 未完成項目是能力快取更新等待、FORMS 詞彙投影額外觀察、恢復首次呼叫缺少窗口宣告；沒有藉降低思考強度、猜欄位或弱化接管保護換取數字。
