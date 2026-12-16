# 應用程式更新

[简体中文](updates.zh-CN.md) · [English](updates.en.md)

舊版無法偵測更新時，請先取得 1.43.25 或更新版本的安裝套件，退出後覆蓋原安裝。保留原資料目錄，不要解除安裝。1.43.24 無法自行取得免登入檢查功能。

在一般設定允許連線後，安裝版匿名存取公開儲存庫 gcsagroup/CodeBuddy-v1。無需 GitHub 帳號、CLI 或權杖。可隨時關閉自動檢查。

Windows 使用 Inno EXE；Mac 自動更新使用相同簽名身分的 `.app` ZIP，DMG 用於首次安裝。本次內部套件未使用公司憑證。正式站外發佈需要 Developer ID Application 與公證。Intel 需要單獨的 x64 包。

每次遞增 `ui/desktop/package.json` 的語義版本，標籤為 `codebuddy-<版本>` 或 `codebuddy-<版本>-<批次>`。用已有 Node 產生清單：

雙平台驗證目錄包含 build-receipt.json、artifacts.json、CodeBuddy-1.43.25-windows-x64.exe 和 CodeBuddy-1.43.25-macos-arm64.zip，後續版本使用對應版本號。以下指令核對版本、大小及 SHA-256 並產生清單，不會自動發行。內部臨時標記套件不可用於正式 Mac 更新。

```text
node scripts/create-update-manifest.cjs --release-dir ./release
```

先建立草稿 Release，完整上傳平台包與清單，核對遠端大小和 SHA-256 再發佈。歷史 Release 沒有清單則略過；已發佈的包需要變更時使用新版本。內部測試用 prerelease，驗收後才進正式頻道。

Electron 管理驗證、下載與更新狀態；Harness 確認沒有進行中的請求或工作並持久化後才退出。Windows 助手等待原程序退出、呼叫 Inno 並核對版本；Mac 交給 Electron/Squirrel 校驗簽名和替換。安裝前再次校驗快取。Windows 失敗記錄位於 Electron 資料目錄的 `updates`，重新開啟會提示。沒有業務資料遷移回滾機制。

自動化測試不等於實際升級驗收；需比對舊版升級後的聊天、設定、加密憑據和真正執行的版本。

參考：[Electron](https://www.electronjs.org/docs/latest/tutorial/updates)、[Inno](https://jrsoftware.org/ishelp/topic_setupcmdline.htm)、[Apple ATS](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking)。沿用現有元件，沒有新增更新框架。

Windows 助手確認接手後才退出應用程式，安裝前再次驗證檔案。恢復下載後安裝須重新驗證公開發行記錄。

安裝版就緒 15 秒後檢查，正常間隔 4 小時。暫時故障依 1、5、15 分鐘重試，限流後等待下一週期。新設定預設正式版，保留已選頻道。正式版略過預發行，兩種頻道均略過草稿及不符平台或架構。設定紅點與側欄按鈕提示可用更新，點選下載後才傳輸安裝包，安裝須確認。

偵測到相容新版後，右上角顯示六秒提醒，同一使用者設定中的同一版本只提醒一次，側欄保留「待下載」按鈕。下載與安裝都需要使用者主動操作。重新啟動前會詢問，選擇「稍後」可保留下載並繼續工作。一般結束程式時不會安裝更新。

隔離驗收使用獨立使用者設定、工作區與快取。正式安裝程式還會修改共用解除安裝項目及連結協定，只指定暫時安裝目錄不等於完整隔離；完整覆蓋升級應在隔離系統中進行。
## 更新面板與恢復

側欄入口直接開啟精簡更新面板，不離開目前對話。關閉面板不取消下載；頻道、自動檢查與診斷可展開查看，主程序持有統一更新狀態。

下載記錄原子儲存到 Electron 使用者目錄的 `updates/download.json`，不含憑證或下載連結。啟動時核對版本、頻道、平台、架構與完整檔案的大小/SHA-256。完整下載恢復為待重新啟動，中斷下載提供手動重試，不自動安裝或續傳部分檔案。舊版沒有記錄時沿用原本檢查流程；手動檢查後可重新驗證並重用同一完整安裝包。不相容或過期記錄不恢復，損壞時可重新檢查。恢復後安裝仍需通過公開發行記錄核對；離線時保留下載等待重試。

安裝環境檢查在停止工作之前執行。Windows 可攜版、Mac DMG/App Translocation 或不可寫目錄會顯示處理方式並保留下載，不停止工作、不關閉終端、不啟動安裝器。原生簽章驗證仍由系統更新元件負責；此預檢不保證防毒軟體或系統之後一定允許安裝。
