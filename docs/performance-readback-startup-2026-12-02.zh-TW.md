# 啟動、模型重讀與逐輪對照

## 真實模型任務

使用 deepseek-v4.1-flash:1017、max、32,000 輸出上限，同一 JSON 任務與桌面主 Agent ACP 設定，每次建立獨立工作區和對話。三組依序為舊→候選、候選→舊、舊→候選。對照為本輪開始時的原始碼。組合候選調整檔案探索描述及執行指引。獨立解析器驗證精確鍵值，六次均通過。Token 包含主請求及標題請求，時間為 session/prompt 至完成。

| 輪 | 主請求 | 全部 Token | 秒 | 主請求 HTTP 秒 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 4→6 | 27,462→42,547 | 15.74→15.11 | 11.41→8.52 |
| 2 | 5→6 | 34,467→43,789 | 13.19→18.63 | 6.31→9.50 |
| 3 | 6→4 | 45,044→27,604 | 28.30→9.03 | 18.67→5.12 |

上一輪第二組的 PowerShell 已從磁碟讀出兩個合計，退出碼為 0。模型隨後用 read 打開相同產物，內容相同。正常退出無法單獨證明合計正確。本次候選第一、二組列目錄後又讀了無關的 sum.cjs，第二組另用 shell 檢查產物。第三組舊版把等值的 2.0、7.0 改寫為 2、7，又重讀並驗證。額外預查和重讀是不同的開銷，無法從軌跡認定某句提示為唯一原因。 [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/model-results.json)

組合候選平均時間 19.07→14.26 秒，平均 Token 35,658→37,980，僅留在實驗目錄。12 月 1 日較早兩次舊版 JSON 為 13.21 秒／27,359 Token 和 16.38 秒／27,639 Token，跨日期及版本。

## 保留的工具提示修改

已找到檔案時回報相對路徑與工具查找方式，移除每一步重複的讀檔要求。工具權限和必要驗證沿用既有處理。以原生 ACP 固定讀取、寫入與檢查序列，兩側產物均正確。四個主請求的工具宣告各省 108 個 UTF-8 位元組，共 432 位元組。此較小改動未單獨使用真實模型額度。 [ACP replay](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

## 啟動與長對話

兩項啟動候選均已撤回。A 並行讀取開發預覽原始碼指紋，B 並行處理通知身份輪詢及開窗。B 三組內部開窗時間均縮短，完整流程及重新整理仍有慢組。表內均為舊→候選秒數。每個視窗均以 2,514 則訊息核對首開、重新整理、重開、首輪、中段及末輪，並核對退出狀態。

| 輪 | A 完整啟動 | B Electron 就緒至建立視窗 | B 完整啟動 | B 重新整理 | B 跳至首輪 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 63.71→81.97 | 1.60→1.46 | 25.62→27.23 | 2.99→3.27 | 0.82→0.84 |
| 2 | 26.85→29.97 | 1.60→1.53 | 26.69→26.69 | 2.96→3.33 | 0.92→1.06 |
| 3 | 25.61→25.83 | 1.62→1.50 | 25.17→26.60 | 2.74→3.07 | 0.77→0.83 |

提早載入原生模組的獨立服務實驗，在空設定檔與 32 個歷史佇列均出現慢組。CSP 候選的策略逐字一致，但預設 Electron 分區的回呼不在主視窗 persist:profile-local 上，已撤回。 [AB/BA](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

最終無探針的 Windows 開發預覽啟動 25.95 秒。長對話重新整理 3.38 秒、重開 1.73 秒、跳到首輪 0.92 秒。較早的首輪跳轉逾 40 秒。安裝版冷啟動本輪未驗證。長對話渲染程式碼未改動。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-readback-shipped.json)

## 原始碼及驗收

工作區 D:/CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，含既有未提交修改，使用 Node 24.20.0。原 600 次評測保留。未提交、推送或發布。

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/skill-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs` — 37/37, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/discovery-tests.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/utils/previewShortcut.test.ts src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 77/77, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/ui-final.log)
- `node .local/readback-start-20261202/run.cjs` — 6/6, exit 0. [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/run-exits.json)
- `node .local/readback-start-20261202/desktop.cjs`, `node .local/readback-start-20261202/notify-desktop.cjs` — 12/12. [A](D:/CodeBuddy-v1/.local/readback-start-20261202/desktop.json) · [B](D:/CodeBuddy-v1/.local/readback-start-20261202/notify-desktop.json)
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs readback-shipped` — exit 0.

SHA-256 · tool-discovery `6829d658ae0c0e4055a478e7bf2db071bb52d5c4bc0c90e510ed4628fe354e52` · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91`.

## 開發預覽的 SDK 編譯

對相同 SDK 原始碼、編譯器和輸出目錄交錯測量，30 個輸出逐檔雜湊一致。下表為完整編譯及已建立快取的增量編譯，首次建立快取為 4.58 秒，翻譯單獨編譯為 0.70 秒。這只涵蓋開發預覽準備階段。獨立故障測試移走夾具的輸出，原生增量編譯退出 0 卻未補回檔案。正式採用需要在產物缺失、變更、編譯失敗或中斷後正確恢復。 [TypeScript](https://www.typescriptlang.org/tsconfig/incremental.html) · [SDK](D:/CodeBuddy-v1/.local/readback-start-20261202/sdk-times.json) · [Fixture](D:/CodeBuddy-v1/.local/readback-start-20261202/incremental-fixture/result.json)

| # | Full (s) | Incremental (s) |
| --- | ---: | ---: |
| 1 | 4.56 | 1.40 |
| 2 | 4.30 | 1.38 |
| 3 | 4.50 | 1.49 |

## 最終原始碼的長任務壓力複測

`node --expose-gc .local/readback-start-20261202/native-soak.mjs after --soak` 結束碼為 0。使用本機模型測試替身，512 輪對話及 480 筆實際檔案讀取回執均通過，重新開啟後還原 5,129 筆歷程事件。執行、審批、暫存回執及子任務關聯均歸零，最後的回呼已回收。在保留歷程的情況下，強制 GC 後的 JS 堆積從 47.13 MiB 增至 68.62 MiB，閒置時為 68.60 MiB，與前版測量取至小數點後兩位一致。多日運行的記憶體上限仍待驗證。 [JSON](D:/CodeBuddy-v1/.local/readback-start-20261202/extended-after.json)
