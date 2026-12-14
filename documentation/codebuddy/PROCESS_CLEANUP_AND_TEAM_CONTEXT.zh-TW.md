# 進程誤清理保護與協作開銷修復

2026-12-08 授權範圍：修復誤殺、減少重複上下文與複核 Token；不自動切換模型。

Low 完整性不保證禁止終止同一登入使用者的進程，實測與 [Microsoft 說明](https://devblogs.microsoft.com/oldnewthing/20120924-00/?p=6523)一致。[Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)繼續負責生命週期，不當作另一身份的隔離。AppContainer 或獨立使用者會改變桌面相容與權限，本次不引入；沒有採用外部實作或新依賴。

常用 Stop-Process、kill/spps、taskkill/taskkill.exe 清理入口先按真實父子關係、建立時間與保留句柄核驗整批目標。外部、宿主和自身進程拒絕；本次 shell 的子進程可停止，WhatIf 無副作用。taskkill 支援 /PID、/IM、/F，其他參數拒絕並引導使用原生 job_kill 管理背景樹。跨 shell 清理不可猜 PID 歸屬。

此層針對誤操作；模組限定 cmdlet、原生絕對路徑及直接進程 API 不在覆蓋範圍，不宣稱抵抗任意原生程式。僅實際清理時載入 helper，不改 ACL、令牌、權限預設、Unicode 或持久化。

模型動態摘要省略僅供觀察的 observedAt，任務未變時不再因此更新上下文；明確查詢及審計保留時間。team_task_get 預設 compact 保留要求、引用、退出事實、複核結論、覆蓋和缺陷，省略重複命令及相同文件證明；detail=full 或 inspect_agent_delivery 可讀完整證據。原生記錄、獨立驗收與失效門檻不變。字元縮減不是實際 Token 或費用降幅，須實測。

回歸涵蓋外部與混合批次、管道、別名、自身進程、正常子進程、WhatIf、穩定上下文、要求更新及缺陷保留。真實多 Agent 流程與構建結果以本批驗收記錄為準，不能以源碼修復代替產品驗收。

成員原先每次工具返回都會在 system 提示中重建當前輪回執索引，破壞穩定前綴。現在所有角色都沿用既有的跨輪邊界投影：當前回執保留於原生工具訊息，上一輪執行來源在新輪保留，冷恢復行為一致。工具目錄或真實角色設定變化仍允許刷新前綴。
