# 2026-11-29 源码整合验收

目录：`D:/CodeBuddy-v1`。整合分支：`codex/integrate-streaming-navigation-20261128`。
基线 `73e5718ac192bdaad5fd4b001adadcf7eb952cb4`，同事分支 `927e87e65be0afffadaada0eb049155175d29192`。

保留双方所有权文档章节，以及本地安装器正常退出更新功能。没有新增文本冲突。修正浏览器全局 lint 声明及队列 Hook 依赖；桌面验收发现编辑后队列暂停但缺少可见恢复入口，现显示“队列已暂停”和“继续发送”。编辑期间禁用恢复，恢复使用既有服务端 resume 操作，不改变排序、不打断当前任务。

## 自动检查

使用既有 Node 24.22.1。相关 Vitest 24 文件 586 项通过；最终队列组件 71 项通过（含新增 2 项，与前述计数重叠）。运行时 131 项通过，原有 2 项跳过中，真实 TypeScript 服务已另行补测通过 1 项，另一项为由父测试调度的条件子测试。媒体与语音 92 项、多目录沙箱 12 项、安装器原生夹具 8 项通过。最终 TypeScript、相关 ESLint、i18n 提取一致性、15 个翻译目录校验及 Git diff 检查退出码均为 0。

用户授权后运行 `node scripts/prepare-typescript-runtime.cjs`，校验锁定 TypeScript 5.9.3 与 typescript-language-server 5.1.3 的 SHA-512、许可证及入口。载荷未提交 Git。通过 `CODEBUDDY_TEST_TS_LSP` 指向该载荷执行 `node --test --test-name-pattern='prepared TypeScript pair' runtime/tests/code-navigation.test.mjs`，验证真实概览、定义和引用查询。

## Windows 桌面验收

使用当前目录 `start-preview.ps1`，独立测试 profile 位于 `.local/integration-20261128/profile`；TUN 的 Meta Tunnel 为 Up。通过真实应用交互完成中文长回复、表格与代码块、运行中补充、输入框清空、队列编辑保存、暂停提示和恢复、未编辑消息自动接续、停止。模型实际返回 `STEER_ACCEPT_OK`、`QUEUE_EDIT_ACCEPT_OK`、`AUTO_QUEUE_OK`；持久历史记录完成和取消回执。会话：`111ae4a5-26d8-4f24-ac40-0f1328bfa64d`。

本地证据：`.local/integration-20261128` 中各测试日志及 `desktop-evidence.json`。测试期间修正了隔离 profile 漏填 provider displayName 的夹具问题；未归因为产品缺陷。热更新重载期间的未完成操作不计为验收通过，已在稳定界面重做。

## 边界

这是上述范围的源码整合验收。安装器使用真实 Inno 原生夹具，未执行完整产品安装包覆盖升级；未执行 macOS 产品验收，也不声称任意混合语言项目或全量工具均已实测。独立测试 profile、载荷、缓存及无关本地报告不提交。
