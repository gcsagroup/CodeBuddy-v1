# Windows 更新前退出

2026-11-29 验收通过，范围为 Windows 当前用户版 `D:\CodeBuddy`，全程使用独立测试数据。旧版覆盖升级、运行中更新阻挡、取消退出后任务继续、再次确认退出、退出后自动续装、完成页启动均已实测。补齐会话草稿后，最终包 `build-HSeQ18` 再次完成真实覆盖安装：A/B 草稿切换与更新后恢复正确；发送 A 收到真实模型 `A_OK`，A 清空且 B 保留，再次正常重启结果不变。95 项桌面自动化测试、9 项原生安装器测试、类型检查、ESLint、语言资源检查均通过。不覆盖 macOS、机器级安装或同一会话的多窗口同时编辑。

用户取消应用内退出确认后，可在安装器点击“再次请求退出”。按钮短暂防抖后恢复；再次请求仍由应用确认，不把请求已发送当作退出成功。仅交接请求的第二个进程立即退出，不启动后端或进入主实例的异步清理流程。

安装器只检测目标安装目录中的应用及后台进程，不阻止其他安装目录或源码预览。无法确定进程路径时保守阻止写入。

交互安装在写文件前显示“更新前需要退出 CodeBuddy”，提供“退出并继续更新”“重新检测”“返回 CodeBuddy”“暂不更新”。每两秒重新检测；退出后自动继续。三十秒仍未退出时提示处理应用内确认或手动退出，不强杀进程。取消等待不撤回已发出的退出请求，也不继续安装。

退出请求通过目标可执行文件的 `--codebuddy-exit-for-update` 参数交给已运行实例。桌面核对可执行文件路径，并复用正常退出流程：任务确认、草稿落盘及运行时关闭。开发实例或其他安装实例拒绝退出请求。请求启动时目标已经退出，则请求进程直接结束，不新开聊天。

旧版本可能忽略该参数：保持等待，用户可手动退出。只有后台进程时不启动新应用。静默安装不主动退出应用，最终 `PrepareToInstall` 仍重新检查进程，防止检查后新进程占用文件。

验证命令：`node --test scripts/installer-update-exit.test.cjs scripts/installer-ui.test.cjs`（9 项、退出码 0）；桌面 Vitest 执行 `draftStore.test.ts`、`newTaskDraft.test.ts`、`SessionDraftBoundary.test.tsx`、`ChatInput.test.tsx`、`ChatInput.queue.test.tsx`、`installerExit.test.ts`（95 项、退出码 0）。`tsc --noEmit`、变更文件 ESLint、语言资源检查及 `node scripts/build-harness-windows.cjs --installer=inno` 退出码均为 0。安装器真实覆盖升级日志亦记录结果 0。原生夹具与真实产品验收分别执行，未互相替代。

参考：[Inno Setup CloseApplications](https://jrsoftware.org/ishelp/topic_setup_closeapplications.htm)、[Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications)。保留现有正常退出所有权，不直接启用强制关闭。

已有会话的输入草稿按会话 ID 保存，复用桌面草稿存储和退出落盘。切换会话或重启后恢复对应草稿；读取失败时先显示重试，避免空输入覆盖原草稿。发送被后端接受后才清除本次提交的草稿，发送失败或等待期间新增的内容保留。草稿存储独立于聊天记录，不迁移、删除或改写聊天历史。此功能无法恢复安装前已丢失的草稿。

构建来源：`221c02f6277ea0a7785002596990ad44991aae70` 加本次修复，候选代码在验收期间哈希未变。app.asar SHA-256：`ac4f3ba3c5234a82a744f1e98c08a8a4d2bd8839ed1c841fd219dd4e02486815`；安装包 SHA-256：`eb7987857e61b3b01d62788d075bfa58738a3d2ba5801b59944752f41b207ef5`。本地证据位于 `.local/update-product-20261129/`，包括 `session-draft-source.json`、`session-draft-tests-final.log`、`fixed-installer-tests.log`、`draft-active-upgrade.log` 及其 `.install.log`；备份与测试数据不提交。个人聊天数据未参与测试，另一个 `C:\Program Files\CodeBuddy` 安装的程序哈希保持不变。
