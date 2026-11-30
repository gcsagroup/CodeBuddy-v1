# 有序歷史通知批次

客戶端在 initialize.clientCapabilities._meta 宣告 `codebuddy/orderedNotificationBatch: 1`。服務端僅在初始化成功後啟用；缺省或未知版本維持獨立 JSON-RPC 物件。新客戶端仍接受舊服務的單條物件，不需資料遷移。

僅 session/load 同步回放區段組包，保持開始標記、歷史、狀態及完成回應的原順序。每批最多 128 條、1 MiB UTF-8；超大工具結果保留為完整單獨物件，不截斷。區段結束及請求/回應前排空，沒有延遲計時器。

客戶端先驗證整個陣列，只接受非空、最多 128 條、無 id 的 JSON-RPC 2.0 通知，依序交給原 SDK。畸形批次斷線；部分歷史不算完成，不自動重新執行任務。重連沿用正常恢復流程，磁碟格式與 owner 不變。

這是有序通知擴充，不採用通用 Batch 的並行亂序處理。參考：[JSON-RPC 2.0 Batch](https://www.jsonrpc.org/specification#batch)。無新增依賴。

回歸需涵蓋新舊版本、大小邊界、完整工具結果、順序、斷線與混合獨立幀；桌面驗收另核對完整內容摘要與點擊到可見耗時。
