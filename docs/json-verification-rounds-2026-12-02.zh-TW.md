# JSON 驗證與最終保留配置

## 取捨與測量方式

保留 Windows 啟動與長對話改動，將內建預設系統指引回退至舊配置。自訂指引仍照原有優先順序生效。最終模型端原始碼與原始舊版相同，依使用者選擇，最終欄沿用該原始碼三次真實回執。上輪交付版與原始舊版為交錯測試。兩個撤回的候選其後各執行三次，任務失敗不重跑。耗時由 session/prompt 至完成，Token 含標題請求。各版使用相同測試資料、專案指引、桌面 ACP 主 Agent、max、32,000 上限和 deepseek-v4.1-flash:1017。

| 輪次 | 配置 | 耗時（秒） | Token | 依序執行的工具 |
| --- | --- | ---: | ---: | --- |
| 1 | 上輪交付 | 9.122 | 27,871 | read → write → pwsh |
| 1 | 原始舊版／最終 | 9.919 | 27,846 | read → write → pwsh |
| 1 | 精簡候選 | 23.371 | 63,089 | read → pwsh → write → pwsh → pwsh → pwsh → read |
| 1 | 字典校驗候選 | 12.384 | 28,032 | read → write → pwsh |
| 2 | 上輪交付 | 9.653 | 27,639 | read → write → pwsh |
| 2 | 原始舊版／最終 | 9.658 | 27,809 | read → write → pwsh |
| 2 | 精簡候選 | 10.147 | 27,460 | read → write → pwsh |
| 2 | 字典校驗候選 | 11.520 | 27,186* | read → write → pwsh |
| 3 | 上輪交付 | 16.292 | 37,421 | read → pwsh → pwsh → pwsh |
| 3 | 原始舊版／最終 | 13.140 | 35,303 | read → write → pwsh → pwsh |
| 3 | 精簡候選 | 18.453 | 36,670 | read → pwsh → pwsh → pwsh |
| 3 | 字典校驗候選 | 33.029 | 47,942 | read → pwsh → pwsh → pwsh → pwsh |

## 工具回執揭示的原因

原始舊版／最終每輪只寫一次。第三輪以過窄的型別條件排除了正確的 Int64，因而再驗一次。上輪交付第三輪等值重寫一次。精簡候選沒有等值重寫，第一輪卻用了七步，包含查檔案存在、校驗誤報、診斷、修正校驗和末次讀回。PowerShell 7.6.9 對兩個欄位的 PSObject.Properties.Count 回傳 [1,1]。字典候選三輪皆使用字典檢查，第三輪的 Compare-Object 直接比較兩個鍵集合時誤報不等，改為逐鍵列舉後通過；三次寫入的數值都符合要求。以十進位精確重算各次輸入，獨立檢查每次可追溯寫入的鍵集合及 JSON 數字型別。

字典候選第二輪出現 502，重送的請求內容逐位元組相同。失敗嘗試沒有用量回執。27,186 為已回傳的 Token，該輪完整用量未知。工具仍只呼叫三次。樣本小且分批執行，模型服務與傳輸波動都計入時間。

## 最終產品驗收

19.873 秒完整啟動 Windows 開發預覽, 3.196 秒重新整理, 1.005 秒重開, 0.729 秒跳至 2,514 則訊息的首輪。桌面已正常退出。此次使用已建立的 SDK 快取。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-compact-summary-rollback.json)

## 原始碼與證據

沿用含既有修改的本機工作區。相對上輪交付，唯一產品差異為 runtime/settings.mjs 的內建預設指引。兩候選工具改動皆已撤回。沒有提交、推送、安裝或發佈。原 600 次評測完整保留。

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · Node 24.20.0 · runtime SHA-256 `66521383b85b24358a5b725b22c17aa6b274f519223ffec64d6b3b5b6a1b61a4`

- `node --test --test-concurrency=1 runtime/tests/settings-runtime.test.mjs runtime/tests/shell-description.test.mjs runtime/harness/test/tool-discovery.test.mjs` — 39/39, exit 0. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/final-tests.log)
- `python .local/retained-count-20261202/artifact-audit.py` — 12/12, exit 0. [JSON](D:/CodeBuddy-v1/.local/retained-count-20261202/artifact-audit.json)
- `object-check.ps1` — PASS. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/object-check.log)
- `node .local/retained-pairs-20261202/desktop.cjs compact-summary-rollback` — exit 0.
- `node .local/retained-count-20261202/model-acp.mjs before json-summary read-edit 2` — exit 0. [ACP replay](D:/CodeBuddy-v1/.local/retained-count-20261202/read-edit/json-summary/round-2-before-1796188284990/result.json)

[ACP attempts](D:/CodeBuddy-v1/.local/retained-count-20261202/summary.json) · [Compare-Object](D:/CodeBuddy-v1/.local/retained-count-20261202/key-collections.json) · [PowerShell](D:/CodeBuddy-v1/.local/retained-check-20261202/powershell-object-count.json) · [settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs)
