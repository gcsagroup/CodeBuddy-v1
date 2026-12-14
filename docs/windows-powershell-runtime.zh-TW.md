# Windows PowerShell 執行環境固定

Windows x64 預設 Harness 執行器經既有 pwshPath 配置固定使用官方 PowerShell 7.6.10 LTS / .NET 10.0.15，不依賴啟動者 PATH。原生執行、權限、Job、取消、回執和模型不變。

Codex 私有 7.7 / .NET 11 的非同步命名管道在限制權杖下拒絕寫入；同場景 7.6.10 捕獲、二進位重定向、Unicode 通過，工作區外寫入仍拒絕。不修改上游 DLL、不擴權、不加管道代理，不宣稱 .NET 11 已修好。PowerShell 為 MIT；代價是套件體積和 LTS 更新維護。

顯式準備：`node scripts/prepare-powershell-runtime.cjs [--archive <官方ZIP路徑>]`。校驗 SHA256，使用既有 Office Python，不全域安裝、不改 PATH、不覆寫不同載荷。身份在 runtime/assets/powershell-runtime.json，載荷在 Git 忽略的 runtime/assets/powershell/；profile 和 staging 校驗，缺失或損壞報錯，不回退宿主、不自動下載。macOS 不變。

既有會話、Agent、權限不遷移，重啟後生效。顯式自訂執行器沿用 SDK 規則，其他版本不在此保證範圍；回滾整套源碼、manifest 與載荷。驗證涵蓋重定向、服務檢查/停止、協作、Unicode、唯讀及跨會話拒絕；結果以本批日誌為準。

[完整證據與參考](windows-powershell-runtime.zh-CN.md)
