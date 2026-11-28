# Windows 更新前結束應用程式

安裝程式只偵測目標安裝目錄的應用程式及背景程序，不阻擋其他安裝目錄或原始碼預覽；無法確認程序路徑時停止寫入。

互動安裝提供「退出並繼續更新」「重新偵測」「返回 CodeBuddy」「暫不更新」。每兩秒重新偵測，結束後自動繼續；三十秒後提示處理應用程式確認或手動結束，不強制終止。取消等待不撤回已送出的結束請求，也不繼續安裝。

目標執行檔以 `--codebuddy-exit-for-update` 將請求交給既有實例。桌面核對執行檔路徑，沿用任務確認、草稿儲存和執行階段關閉流程。開發實例及其他安裝實例拒絕請求。若目標已結束，請求程序直接結束，不建立新聊天。

舊版本不支援時可手動結束。僅剩背景程序時不啟動新應用程式。靜默安裝不主動結束應用程式；`PrepareToInstall` 在寫入前再次檢查。

驗證：`node --test scripts/installer-update-exit.test.cjs scripts/installer-ui.test.cjs`、桌面 `installerExit.test.ts` 與型別檢查。原生測試涵蓋取消、結束請求、手動結束、舊版不回應、背景程序及其他安裝實例。測試夾具不代表真實產品覆蓋升級通過；仍須使用包含兩端修改的新安裝包驗證。

參考：[Inno Setup](https://jrsoftware.org/ishelp/topic_setup_closeapplications.htm)、[Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications)。
