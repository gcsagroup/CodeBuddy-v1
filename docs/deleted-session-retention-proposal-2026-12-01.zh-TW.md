# 已刪除會話的原生 Agent 回收方案

2026-12-01；D:\CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb + dirty。使用者已批准方案 A；實作與驗收結果見同日 performance-next 報告。

## 已重現事實

隔離夾具透過真實 ACP 連續執行 30 次 session/new → session/delete，每次等待持久化刪除清理佇列歸零。產品 state.json 的 sessions 最終為空，原生註冊表卻仍保留全部 30 個 Agent。強制 GC 後 heapUsed 從 64,114,072 增至 67,632,960 位元組；關閉整個 Host 後 Agent 歸零，heapUsed 回到 64,632,448。未呼叫模型；空會話樣本不能估算大型歷史的增長量，也不是多日壓力測試。

證據：.local/performance-next-20261201/deleted-retention-1796100237756/result.json。重現：node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs。唯讀測試插樁只觀察註冊表。

## 根因與 owner

Compat 的持久化刪除 owner 記錄 tombstone，SessionDeletionCleanup 清理能力與排程；runtime/harness/driver.mjs 的 releaseNativeSessionCapabilities 只釋放本地工具作用域。官方 dsh-api-session-controller 在建立或恢復 Agent 時取得原生 AgentHandle，但只回傳 agent，未提供對應會話的明確回收入口。AgentRegistry 的公開契約要求持有 handle.dispose() 的 owner 才能銷毀 Agent；下游不得直接刪除註冊表或銷毀裸 Agent 的上下文。

## 建議方案 A

使用既有 hash 鎖定的官方相容契約機制，補充 API Session owner 的句柄管理與內部回收入口，不替換 Agent loop、不改 ACP wire。

1. 原有建立／恢復 owner 保存回傳的 AgentHandle；不為取得句柄而恢復已刪除會話。
2. 接受刪除後，既有清理流程先清理能力與排程，再請原生 owner 釋放該會話句柄。持久化原始紀錄按既有規則保留，不改 tombstone 與刪除可見性。
3. 不強制終止活動任務、背景 jobs 或執行中的子 Agent；重用清理 journal 的重試及關閉等待，先依鎖定 SDK 驗證銷毀順序。
4. 僅處理已刪除會話，不新增一般閒置會話 LRU、不重寫持久化或另建生命週期狀態機。
5. 更新權威地圖、來源摘要與三語紀錄，上游升級時重新審核。

驗收：真實 ACP 刪除後原生註冊表歸零；含大型工具結果的會話可被 GC 回收；活動會話／子任務／job 不受誤殺；重複刪除、清理失敗重試、重新啟動恢復、Host 關閉與官方會話恢復迴歸。使用離線夾具，不消耗額外模型額度。

## 替代方案與風險

B：保留現況並說明退出應用程式後回收。無實作成本，但長時間使用的記憶體保留仍未解決。

不採用定期重新啟動 Host、直接刪 registry 或跨 owner 強拆 scope，避免破壞其他會話和原生生命週期保證。

A 需維護新的原生內部回收契約，與上游版本耦合。AGENTS.md 要求新增核心抽象前提供方案與遷移邊界；使用者已明確批准 A，按此實作，毋須重複審批。最終證據見同日 performance-next 報告。
