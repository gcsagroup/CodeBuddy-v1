# Mac 表單速度與流連接復驗（2026-11-20）

本輪完成了 Provider 元數據與流連接修復，整輪平均和中位耗時均下降，填寫與保護回歸通過。**總輸入 token 未下降，成功的任務模型調用數也未下降；不能稱為所有性能目標全部解決。** 這是對上一份 `mac-forms-latency-2026-11-20.zh-TW.md` 的後續記錄，舊記錄不覆蓋。

## 修復了什么

1. 已知 Ollama 云端的 OpenAI 兼容配置，仍先請求未知服務的 `/openapi.json`，隨後才調用 `/api/show`。現在直接使用 Ollama 的能力來源，省去冗余探測；能力檢查、緩存期限和 high 思考強度保留。緩存到期後的真實 `/api/show` 仍會等待，本組一次約 2.4 秒。
2. 鎖定的 OpenAI SDK 在 `[DONE]` 後取消響應體，破壞 HTTP 連接復用。本地 Windows/Mac 復現均為四個流請求建立四條連接，而消費完整響應體只需一條。采用現有 SDK 兼容補丁入口，只在 SDK 已識別真正結束標記後，後臺排空最多 1 秒或 64 KiB；提前退出、異常和用戶取消仍立即取消。未修改 node_modules 或依賴版本。
3. 只修 SDK 後，真機連接仍為 0/16 復用。追蹤發現 Harness 適配器在正常完成的 finally 中再次 abort。現在僅對成功且已正常耗盡的 `openai-completions` 流省掉這次多余 abort，其余路徑保持原行為。邊界參考 [openai-node #3050](https://github.com/openai/openai-node/issues/3050)，并以本地復現和集成測試確認，未將上游討論當成已合入修復。
4. 增加結束標記、最後內容、finish、消費者等待、響應體結束時間點。中文舊慢請求共 28.272 秒，最後工具參數到塊結束之間有 26.338 秒；舊日志不能區分服務端遲發結束標記與客戶端收尾，不能全部歸因于 FORMS。最新六輪最後內容至 finish 最大 130 ms，消費者累計等待最大 40 ms。
5. 工具描述說明 FORMS 已內置，無需另外搜索；恢復首個觀察明確提供 `window_title`。補充中文觀察後一次傳入字段/實體投影的流程，以及簡潔結果回執。仍有一輪漏傳實體投影後重新觀察，未用猜測、自動翻譯或放寬綁定替代模型決策。

本地 FORMS 實際推理很短，例如 `cn-lean-1` 兩個目標分別 3.83/2.27 ms。增加 FORMS 後的主要額外成本是主模型決定映射、觀察往返和反復攜帶上下文，并非這幾個毫秒。每輪保留真實推薦值、控件索引與原生回讀證據。

## 同條件對照

同一 Mac、Safari、本地表單、Ollama `deepseek-v4.1-flash`、`high`。中文標準、英文、中文口語三種固定指令各兩輪，每輪恢復相同空目標值及已知賬單郵箱/備注。普通輪由運行中的 CodeBuddy ACP 發起真實原生操作，并在 RustDesk 核對；接管的發起和恢復從 Mac CodeBuddy 可見聊天框執行。

| 指標，每組 6 輪 | 基線 base | 最終 lean |
| --- | ---: | ---: |
| ACP 整輪平均 | 41.180 s | 17.000 s |
| ACP 整輪中位 | 40.181 s | 17.021 s |
| 中文標準平均 | 39.581 s | 17.021 s |
| 英文平均 | 40.181 s | 16.796 s |
| 中文口語平均 | 43.779 s | 17.183 s |
| 輪次外等待平均 / 中位 | 2.117 / 0.652 s | 0.907 / 0.519 s |
| 輸入 token，含 cache read | 578,195 | 585,580 |
| 其中非緩存輸入 token | 117,855 | 95,212 |
| 輸出 token | 8,436 | 7,960 |
| 任務請求嘗試 / 成功請求 | 44 / 42 | 42 / 42 |
| 工具調用 | 39 | 37 |
| 連接復用次數 / 發送請求數，含標題 | 2 / 48 | 36 / 48 |

總輸入增加 1.3%，非緩存輸入減少 19.2%，輸出減少 5.6%；緩存比例不能單獨歸因于代碼，也不據此估算費用。標題輔助請求另列于 `verified.json`，不在任務 token 表內；最新六輪標題尾部等待均為零。輪次外等待定義為 ACP 整輪減 Harness turn/start 到 turn/end，包含準備和結算，不是操作員換表/輸入指令的時間。

基線保留了兩次約 10 秒建連超時及成功重試，以及一次約 32.5 秒響應頭等待；不能將平均下降 58.7% 全歸功于修復。中間版本 fast/final/lean 的平均分別 18.575/20.055/17.000 秒，說明模型/網絡波動仍存在。更直接的改進證據是：無超時的 fast 六輪請求發送前等待合計 19.496 秒，完整修復後的 lean 為 6.047 秒，并實際復用了連接。

共 26 個普通輪（base 6、fast 6、SDK-only 2、final 6、lean 6）全部公司/工作郵箱 2/2 正確、賬單郵箱與備注逐字保留、提交 0；最新六輪目標共 12/12。兩次窗口未正確關閉導致第二標簽頁的準備失配單獨保留，未用于同條件統計；產品真實網絡慢請求沒有剔除。

## 保護與真實產品驗收

- 同名郵箱：只填公司，兩個舊郵箱保留，明確報告無法區分。
- 聚焦搶走控件：原生層拒絕寫入；表單和彈窗均未改，模型只重新觀察；任務結束後才人工清理彈窗。
- 公司已輸入、回執前終止隔離原生 worker：返回 `DESKTOP_STOPPED`，本輪不再操作；同一會話恢復後重新觀察，只補郵箱，公司沒有重放。
- 物理 Esc：可見聊天會話 `b675dcf7-ecd6-485e-98db-1cbe7ac53b78`，控制執行中按 Esc，之後沒有輸入；新一輪明確恢復後重新觀察、填寫每個目標一次，保留參考代碼并取消臨時彈窗。首次恢復觀察包含 `window_title`，無舊版聲明遺漏拒絕。
- 額外彈窗輪 `5c6ee73d-a109-473c-9ff4-0d26825adab9` 正確完成；Esc 晚于最後一次寫入，**不算接管證據**。

Windows 按鍵時間與 Mac 日志約差 1 秒，驗證器用三次 SSH 往返的實測時鐘邊界對齊，未直接比較未校準時間。斷線覆蓋原生執行器回執丟失，不代表所有 Wi-Fi、RustDesk 或休眠場景。此次未重跑 Preview PDF 全套或 CUA 識圖 API 性能，不將此前結果冒充本批重測。

## 文件、構建與檢查

Windows `D:\CodeBuddy-v1`，`main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`；Mac 同步工作區 `/Users/erjinyi/Desktop/work/CodeBuddy-v1`，Git HEAD `732113504de3601ab087a609ce20827b814db2c2`。兩邊有既有未提交改動；本輪未建分支、提交或推送。此前 Windows 2,477 文件清單的無關路徑無漂移，本輪 12 文件逐字節一致；不能只用 Mac Git HEAD 表示運行源碼。

本輪涉及：`runtime/providers.mjs`、`runtime/tests/providers.test.mjs`、`runtime/harness/computer-skill.mjs`、`runtime/harness/tool-discovery.mjs`、`runtime/harness/transport-observation.mjs`、`runtime/harness/test/transport-observation.test.mjs`、`runtime/harness/sdk-budget-contract.mjs`、`runtime/harness/sdk-budget/stream-completion-patch.mjs`、`runtime/harness/sdk-budget/adapter-patch.mjs`、`runtime/harness/test/stream-completion.test.mjs`、`runtime/harness/test/request-fit-integration.test.mjs`、`runtime/harness/skills/computer-use/SKILL.md`。這些文件包含先前工作，整份 Git diff 不全屬于本輪。

通過既有 `start-preview.sh` 啟動的 Mac runtime PID 56596，啟動時間 `2026-11-20T01:37:50.483Z`，source/current hash 均為 `dac91d8d0dd737069adfb6543ba94dd1b42e5e5dc38d3542d67cbcb8377b661c`，無需重啟。技能單獨 hash 為 `18027a72927ef1e92de22db8f327e47f280cea02f72050e47bfff964095f0491`。原生 helper hash 保持 `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`。這是開發預覽，不是新安裝包。

以下 `node --test` 組均退出 0；Windows 使用已有 Node 24.20.0，Mac 使用已有 Node 24.21.0，各組存在重疊，不相加為獨立用例數：

```text
Windows: runtime/tests/providers.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/tool-discovery.test.mjs — 68/68
Windows: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/harness/test/transport-observation.test.mjs — 128/128
Mac: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/model-response-validation.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/tests/desktop-coordinator.test.mjs — 180/180
Windows + Mac: runtime/harness/test/computer-skill.test.mjs — 各 5/5（最終技能修改後）
```

Mac Provider/發現/計時組另有 71 通過、1 平臺憑據測試跳過。新增測試覆蓋結束後的連接復用、排空時間/字節上限、提前返回、結束前後取消、錯誤流與完整 Harness 四輪復用。`verify.py --final`（26 輪）、`verify-safety.py`（四組保護及額外彈窗輪）、12 文件 parity、相關 `git diff --check` 均通過。未改 Rust，未新建 DMG。

兩機證據目錄 `.local/mac-forms-latency4-20261120`：`verified.json`、`detail-summary.json`、`transport-summary.json`、`safety-verified.json`、`delivery-parity.json`、`final-identity.json`、`sessions/` 與測試日志。夾具網頁已關閉，服務器 PID 54456 已停止；保留候選預覽及本地證據。剩余優化項是偶發漏傳實體映射、冗長最終回復和能力刷新等待；本輪沒有通過降低準確率、取消投影校驗或弱化停止保護來換速度。
