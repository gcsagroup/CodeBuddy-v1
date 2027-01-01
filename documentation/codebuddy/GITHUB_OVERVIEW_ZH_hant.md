<p align="center"><a href="../../README.md">简体中文</a>　·　<strong>繁體中文</strong>　·　<a href="GITHUB_OVERVIEW_EN.md">English</a></p>

<h1 align="center">CodeBuddy</h1>

<p align="center">
  <strong>在專案裡修改程式碼、檢查差異，也能把一段會議紀錄整理成可追蹤的任務。</strong><br>
  適用於 Windows x64 與 Apple Silicon Mac 的桌面應用程式 · 1.43.27
</p>

<p align="center">
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-windows-x64.exe"><strong>下載 Windows x64 安裝程式</strong></a>　·　<a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-macOS-arm64-GCSA-Notarized.dmg"><strong>下載 Mac Apple Silicon 磁碟映像檔</strong></a>
  <br><a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/tag/codebuddy-1.43.27">版本說明與檢查碼</a>
</p>

<p align="center">
  <a href="../../docs/assets/readme/role-library.png"><img src="../../docs/assets/readme/role-library.png" width="990" alt="按類別瀏覽 35 個角色，或從介面改善、會議紀錄和問題排查開始"></a>
</p>

## 安裝與連接模型

- **Windows x64**　執行 EXE。升級時選用原本的安裝範圍和目錄。此版 Windows 安裝程式未簽署，下載後請比對發布頁的 SHA-256。 Windows 內建自訂版 Node.js 24.22.1，包含 [libuv 子行程管線修正](https://github.com/libuv/libuv/pull/5467)，用於解決在受限工作區擷取命令輸出時的 `EPERM` 錯誤。安裝程式不會替換系統 Node.js。
- **macOS · Apple Silicon**　開啟 DMG，將 CodeBuddy 拖到「應用程式」，再從該目錄啟動。DMG 已使用 Developer ID 簽署並通過 Apple 公證。ZIP 供應用程式內更新使用。

首次啟動時，在「連接模型」頁面輸入 Loop API 金鑰，按**驗證並進入**。若使用其他服務，按**使用其他模型服務**，選擇**自訂連線**或**本機 Ollama**。驗證可能消耗模型額度。之後可在**設定 → 模型設定 → 模型連線**管理連線，在輸入框下方切換目前對話的模型。

> 專案檔案保存在電腦上。使用雲端模型時，請求可能包含選取的檔案內容與工具結果。送出前請確認服務商、權限和資料範圍。

## 從一段會議紀錄開始

打開 **智慧體與團隊**，在辦公資料類別找到會議紀錄助手。點選範例後，文字會先填入輸入框。可以先編輯任務、補充資料，確認後再送出。

<p align="center">
  <a href="../../docs/assets/readme/meeting-notes.mp4"><img src="../../docs/assets/readme/meeting-notes.gif" width="950" alt="依決議搜尋會議紀錄助手並補充紀錄"></a>
</p>

[觀看高畫質錄影](../../docs/assets/readme/meeting-notes.mp4) · MP4 · 14 s

錄影使用簡體中文介面、虛構的會議紀錄和本機測試模型，展示送出前的草稿。

第一次試用可以直接貼上這段文字。

> 將週會紀錄分成已決議、待辦和待確認三部分。每項待辦都列出負責人與期限，沒提到的項目請填「待確認」。
>
> 週三前由林曉確認樣品，陳宇負責週五發布。預算尚未決定，留待下次會議再討論。

## 完成一次變更

1. **先讀專案**　在新任務中選擇本機資料夾。也可以在新增專案時從 GitHub 複製，依提示連接帳號並選擇儲存庫。
2. **界定範圍**　例如「先查明登入失敗後按鈕為何一直轉圈，再修正並補上測試。保留我尚未提交的變更，先別推送。」
3. **檢查結果**　在對話中核對修改與測試結果。開啟 Git 面板檢視分支、已暫存與未暫存的差異。只暫存這次要交付的檔案。
4. **決定何時提交**　依暫存內容產生提交標題，確認標題和檔案後再提交。推送前請先確認目標儲存庫與分支。

## 需要分工時

內建 **35 個智慧體與 4 個團隊**。例如介面改善團隊由 UI 設計師負責，前端開發工程師與 QA 工程師依任務參與。選擇自訂即可更換成員、修改職責。同名的預設角色與個人副本會標示「預設」或「我的」。

<p align="center">
  <a href="../../docs/assets/readme/interface-team.png"><img src="../../docs/assets/readme/interface-team.png" width="930" alt="介面改善團隊的三人分工與範例任務"></a>
</p>

## 依任務選擇工具

在工具箱管理內建工具、技能和外部 MCP 服務。整理試算表可以先檢查文件工具，處理程式碼先看開發工具。操作電腦或瀏覽器前，請確認目標視窗、工作目錄和權限。

<table>
  <tr>
    <td width="50%" valign="top"><a href="../../docs/assets/readme/toolbox-view.png"><img src="../../docs/assets/readme/toolbox-view.png" alt="工具箱中的內建能力、技能與外部 MCP 分類"></a><br><sub>工具箱中的內建能力、技能與外部 MCP 分類</sub></td>
    <td width="50%" valign="top"><a href="../../docs/assets/readme/meeting-draft.png"><img src="../../docs/assets/readme/meeting-draft.png" alt="使用會議紀錄助手起草任務，送出前可編輯內容"></a><br><sub>使用會議紀錄助手起草任務，送出前可編輯內容</sub></td>
  </tr>
</table>

## 延伸閱讀

[使用文件](../../docs/README.zh-TW.md) · [Mac 安裝](../../docs/macos-installation.zh-TW.md) · [應用程式內更新](../../docs/updates.zh-TW.md) · [資料目錄](../../docs/storage-layout.zh-TW.md)

[從原始碼啟動與建置](../../docs/development.zh-TW.md) · [參與貢獻](../../CONTRIBUTING.md) · [安全問題回報](../../SECURITY.md) · [回報問題](https://github.com/gcsagroup/CodeBuddy-v1/issues) · [取得安裝程式](https://github.com/gcsagroup/CodeBuddy-v1/releases)
