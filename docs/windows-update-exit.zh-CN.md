# Windows 更新前退出

安装器只检测目标安装目录中的应用及后台进程，不阻止其他安装目录或源码预览。无法确定进程路径时保守阻止写入。

交互安装在写文件前显示“更新前需要退出 CodeBuddy”，提供“退出并继续更新”“重新检测”“返回 CodeBuddy”“暂不更新”。每两秒重新检测；退出后自动继续。三十秒仍未退出时提示处理应用内确认或手动退出，不强杀进程。取消等待不撤回已发出的退出请求，也不继续安装。

退出请求通过目标可执行文件的 `--codebuddy-exit-for-update` 参数交给已运行实例。桌面核对可执行文件路径，并复用正常退出流程：任务确认、草稿落盘及运行时关闭。开发实例或其他安装实例拒绝退出请求。请求启动时目标已经退出，则请求进程直接结束，不新开聊天。

旧版本可能忽略该参数：保持等待，用户可手动退出。只有后台进程时不启动新应用。静默安装不主动退出应用，最终 `PrepareToInstall` 仍重新检查进程，防止检查后新进程占用文件。

验证：`node --test scripts/installer-update-exit.test.cjs scripts/installer-ui.test.cjs`；桌面 `installerExit.test.ts` 与类型检查。原生夹具验证取消、退出请求、手动退出、旧版不响应、后台进程和其他安装实例；夹具不等于实际产品覆盖升级。完整升级还需用包含两端改动的新安装包验证。

参考：[Inno Setup CloseApplications](https://jrsoftware.org/ishelp/topic_setup_closeapplications.htm)、[Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications)。保留现有正常退出所有权，不直接启用强制关闭。
