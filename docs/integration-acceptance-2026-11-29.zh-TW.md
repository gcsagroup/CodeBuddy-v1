# 2026-11-29 原始碼整合驗收

目錄 `D:/CodeBuddy-v1`；分支 `codex/integrate-streaming-navigation-20261128`。基線 `73e5718ac192bdaad5fd4b001adadcf7eb952cb4`，合入 `927e87e65be0afffadaada0eb049155175d29192`。保留雙方文件與本機安裝器修改，沒有新增文字衝突。

桌面驗收發現編輯後佇列暫停卻缺少恢復提示，補上暫停狀態與繼續傳送按鈕。編輯中禁用恢復，沿用服務端 resume，不改排序、不打斷目前任務。另修正 lint 宣告與 Hook 依賴。

既有 Node 24.22.1：前端 24 檔案 586 項通過，最終佇列 71 項通過（計數重疊）；執行時 131 項通過，真實 TypeScript 另補 1 項通過，剩餘跳過為父測試調度的條件子測試。媒體語音 92 項、多目錄沙箱 12 項、安裝器原生夾具 8 項通過。最終型別、相關 ESLint、i18n 與 diff 檢查退出碼均為 0。

經授權準備鎖定 TypeScript 5.9.3 與 typescript-language-server 5.1.3，驗證 SHA-512、授權文件及入口；真實語言服務完成概覽、定義、引用查詢。載荷不提交。

使用本目錄 start-preview.ps1 與隔離 profile；TUN Meta Tunnel 為 Up。真實視窗完成長回覆、表格與程式碼、執行中補充、清空輸入、佇列編輯及恢復、自動接續、停止。模型回覆三個驗收標記，持久歷史包含完成與取消回執。會話 `111ae4a5-26d8-4f24-ac40-0f1328bfa64d`，證據 `.local/integration-20261128/desktop-evidence.json`。修正過測試 profile 缺少 displayName；熱更新期間未完成的操作不算通過，已重做。

範圍限上述原始碼整合。安裝器為原生夾具驗證，未執行完整產品覆蓋升級或 macOS 驗收。測試資料、快取及無關報告不提交。詳細命令見同名簡體中文版。
