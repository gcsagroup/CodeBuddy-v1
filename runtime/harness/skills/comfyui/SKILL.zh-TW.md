---
name: comfyui
description: 選擇已儲存圖片工作流，生成與編輯圖片。
---

# ComfyUI 圖片

使用 generate_image，缺少時用 search_mcp_tools 查詢。技能不授予權限。先 operation=inspect，依服務、模型與模式操作；雲端圖片模型不使用 ComfyUI 節點參數。編輯圖片傳 reference_images，先查看參考像素，使用附件原始路徑或工作區圖片。

僅要求方案或診斷時不生成。宿主解析目前要求的工作流，不以舊 workflow_name 覆寫；缺失、歧義或不相容時不替換。prompt、width、height、seed 使用專用欄位，workflow_parameters 依目前 tunable_parameters，保留未要求調整的值。不得下載模型、安裝節點、繞過 creation_allowed 或覆寫工作流。

只提交一次，以 job_id、operation=status、wait_seconds=240 等待；submission_unknown 不重提。僅以完成回執的本機檔案交付，失敗如實說明。requests.json 圖片樣例不是待執行任務。
