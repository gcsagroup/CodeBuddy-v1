---
name: comfyui
description: 选择已保存图片工作流，生成和编辑图片。
---

# ComfyUI 图片

使用 generate_image。缺少工具时用 search_mcp_tools 查询该名称；技能不会授予工具权限。

先 operation=inspect，按返回的服务、模型及模式操作。云端图片模型不使用 ComfyUI 节点参数。图片编辑提供 reference_images，并先查看真实参考图；使用附件原始路径或工作区图片，不通过改扩展名转换格式。

用户只要方案或诊断时不要生成。当前用户请求的工作流选择由宿主解析器负责；生成时不要用旧 workflow_name 覆盖选择。工作流不存在、歧义或不兼容时报告具体问题，不自行替换。

使用 prompt、width、height、seed 专用字段；workflow_parameters 的 ID、值和限制必须来自当前 inspect 的 tunable_parameters，未要求改变的参数保留。不得下载模型、安装节点、绕过 creation_allowed 或覆盖服务端工作流。

每个任务只提交一次，保留 job_id，以 operation=status、wait_seconds=240 等待。submission_unknown 不重提；失败报告真实原因。只有完成回执返回本地文件才可交付，不把提示词、预览或排队状态称作完成。参考 requests.json 中图片样例，样例不是待自动执行的任务。
