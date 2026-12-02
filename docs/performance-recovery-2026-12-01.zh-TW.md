# 效能退化撤回與 Windows Shell 驗收

本輪撤回未通過效率驗收的兩批執行指引，保留安裝器、Tailwind 掃描範圍及會話呈現修正，另完成 Windows Shell 編譯結果重用。不能宣稱全部目標達標。

上批八次模型任務產物均正確，但後版 JSON 耗時增加 92.9%、Token 增加 105%；程式任務分別增加 29.1%、27%。單次提示縮短不足以抵消額外請求、預查、讀回和驗證腳本糾錯。日誌未證明宿主強制增加步驟，也不能認定某句指引是唯一原因。

## 實際修改

- `runtime/harness/driver.mjs`、`profile.mjs`、`tool-discovery.mjs` 恢復為上一批三份 before 快照；修改前核對身分並備份退化候選，保留較早未提交修改。刪除對應新指引的文字測試。
- `windows-sandbox-native.mjs` 在既有 provider 內保留原 C# 的 11776 位元組編譯結果；首次仍編譯，之後寫入每次臨時控制目錄載入，結束刪除，provider 釋放時清除記憶體。每次仍掃描權限、確認目錄身分，原取消與逾時機制保留；不建立全域磁碟快取、常駐服務或權限結果快取。`WorkspaceLabelAccess.cs` 未改。
- `windows-label-preparation.test.mjs` 補驗新增檔案、取消恢復、臨時 DLL 清理及保留 provider 引用時的記憶體釋放。
- `windows-sandbox-responsiveness.test.mjs` 修正兩個測試的同步入隊假設，等待真實 worker／佇列狀態；保留原失敗、截止時間及恢復斷言。

使用既有 PowerShell 5.1 [Add-Type 編譯與載入介面](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/add-type?view=powershell-5.1)。權限演算法、公共協定及 owner 不變。開發期間修改 C# 後須重啟 provider，沒有跨程序持久化組件。

## 三組真實本地對照

使用既有 Node 24.20.0，同一工作區；順序 before/after、after/before、before/after，每個程序首次一次、重用三次。改前程式由限於基準的 hook 載入，worker witness 確認生效；改後為目前原始碼。24 次 Shell 寫入均經獨立 JSON 驗證。未呼叫付費模型，初始化另存。

單位：秒；熱呼叫為每個程序後三次均值。

| 組 | 首次 before→after | 熱呼叫 before→after | 熱呼叫變化 |
| --- | ---: | ---: | ---: |
| 1 | 3.875→3.408 | 2.894→2.236 | -22.7% |
| 2 | 3.805→3.497 | 2.625→2.681 | **+2.1%** |
| 3 | 3.823→3.747 | 2.958→2.597 | -12.2% |
| 均值 | 3.834→3.551 | 2.826→2.505 | -11.4% |

全部呼叫均值 3.078→2.766 秒（-10.1%）；熱權限準備 724→408 毫秒（-43.6%），三組均下降。另五組交錯原型為 528→348 毫秒，環境不同不得合併。首次仍編譯，不把首次差異全歸因於重用。第二組熱呼叫變慢保留；負載、快取及程序建立仍有波動。這不是模型任務、桌面啟動或 Token 對照。

## 驗證與邊界

所有命令在 `D:\CodeBuddy-v1` 執行，使用現有 Node 24.20.0；完整命令見 [簡體報告](performance-recovery-2026-12-01.zh-CN.md)，證據位於 `.local/optimization-recovery-20261201/`。

- driver／discovery／vision／profile 六個目標：`node --test --test-concurrency=1`，退出 0，67 項通過。
- label-preparation／eligibility／deadline 三個目標：最終退出 0，13 項通過。首次私有欄位與 Cordis Proxy 不相容，退出 1；修正後通過，失敗日誌保留。
- sandbox lifecycle／responsiveness／control 三個目標：首次退出 1，25/27 通過。兩項失敗在改前原始碼同樣重現；修正測試時序後，responsiveness 11/11 通過、退出 0。未重跑已通過的 120 秒案例。
- 新增釋放斷言後，`--test-name-pattern="repeated label preparation"`：1/1 通過、退出 0。
- `measure-label.mjs`、`shell-compare.mjs`、`summarize.mjs` 正式採集與彙總退出 0；早期腳手架曾因 import URL、worker stderr 收證失敗，修正後才形成對照，沒有付費模型重跑。
- `git diff --check` 退出 0。有效結果覆蓋 107 個相關回歸。

真實 ACP 的 120 秒鎖等待恢復通過；會話匯出 3 毫秒、日誌匯出 35 毫秒、新會話 49 毫秒，獨立取消 75 毫秒。模型服務為本地夾具。已驗程序崩潰、佇列截止、取消、TEMP 保留與退出釋放；不是多日零洩漏證明。自建程序與臨時夾具已按清理路徑退出，證據保留。

來源為 `main` / `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加既有 dirty worktree，SHA-256 見 `summary.json`，恢復核對見 `rollback.json`。沒有提交、推送、下載依賴、改憑據、重跑原 600 次評測或使用真實模型額度。沒有重新打包或取代安裝版，也未完成目前桌面產品 E2E。

已確認局部 Shell 收益及撤回失敗候選；真實 Token 總量、額外讀回、啟動／重新整理穩定改善和多日記憶體仍未證實。歷史模型與桌面結果見 [前批報告](performance-rounds-2026-12-01.zh-TW.md)，不可把舊 baseline 當作恢復後新測量。
