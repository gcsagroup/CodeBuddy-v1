# JSON 验证与最终保留配置

## 取舍与测量口径

保留 Windows 启动和长会话改动，将内置默认系统指引回退到旧配置。自定义指引仍按原有优先级生效。最终模型侧源码与原始旧版相同，按用户选择，最终栏复用该源码三次真实回执。上轮交付版与原始旧版为交错测试。两个撤回的候选随后各执行三次，任务失败不重跑。耗时从 session/prompt 至完成，Token 含标题请求。各版使用相同夹具、项目指引、桌面 ACP 主 Agent、max、32,000 输出上限和 deepseek-v4.1-flash:1017。

| 轮次 | 配置 | 耗时（秒） | Token | 依次执行的工具 |
| --- | --- | ---: | ---: | --- |
| 1 | 上轮交付 | 9.122 | 27,871 | read → write → pwsh |
| 1 | 原始旧版／最终 | 9.919 | 27,846 | read → write → pwsh |
| 1 | 精简候选 | 23.371 | 63,089 | read → pwsh → write → pwsh → pwsh → pwsh → read |
| 1 | 字典校验候选 | 12.384 | 28,032 | read → write → pwsh |
| 2 | 上轮交付 | 9.653 | 27,639 | read → write → pwsh |
| 2 | 原始旧版／最终 | 9.658 | 27,809 | read → write → pwsh |
| 2 | 精简候选 | 10.147 | 27,460 | read → write → pwsh |
| 2 | 字典校验候选 | 11.520 | 27,186* | read → write → pwsh |
| 3 | 上轮交付 | 16.292 | 37,421 | read → pwsh → pwsh → pwsh |
| 3 | 原始旧版／最终 | 13.140 | 35,303 | read → write → pwsh → pwsh |
| 3 | 精简候选 | 18.453 | 36,670 | read → pwsh → pwsh → pwsh |
| 3 | 字典校验候选 | 33.029 | 47,942 | read → pwsh → pwsh → pwsh → pwsh |

## 为什么会多走步骤

原始旧版／最终每轮只写一次。第三轮用过窄的类型条件排除了正确的 Int64，于是又验一次。上轮交付第三轮做了一次等值重写。精简候选没有等值重写，第一轮却用了七步，包括查文件是否存在、校验误报、诊断、修正校验和末次读回。PowerShell 7.6.9 对两个字段的 PSObject.Properties.Count 返回 [1,1]。字典候选三轮均使用字典校验，第三轮的 Compare-Object 直接比较两个键集合时误报不等，改成逐键枚举后通过；三次写入的数值都符合要求。用十进制精确重算每次输入，对每次可追溯写入独立核对键集合及 JSON 数字类型。

字典候选第二轮出现 502，重发的请求内容逐字节相同。失败尝试没有用量回执。27,186 为已返回的 Token，该轮完整用量未知。工具仍只调用三次。样本小且分批运行，模型服务和传输波动都计入耗时。

## 最终产品验收

19.873 秒完整启动 Windows 开发预览, 3.196 秒刷新, 1.005 秒重开, 0.729 秒跳到 2,514 条消息的首轮。桌面正常退出。本次使用已建立的 SDK 缓存。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-compact-summary-rollback.json)

## 源码与证据

沿用含既有改动的工作区。相对上轮交付，唯一产品差异为 runtime/settings.mjs 中的内置默认指引。两个候选的工具改动均已撤回。没有提交、推送、安装或发布。原 600 次评测完整保留。

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · Node 24.20.0 · runtime SHA-256 `66521383b85b24358a5b725b22c17aa6b274f519223ffec64d6b3b5b6a1b61a4`

- `node --test --test-concurrency=1 runtime/tests/settings-runtime.test.mjs runtime/tests/shell-description.test.mjs runtime/harness/test/tool-discovery.test.mjs` — 39/39, exit 0. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/final-tests.log)
- `python .local/retained-count-20261202/artifact-audit.py` — 12/12, exit 0. [JSON](D:/CodeBuddy-v1/.local/retained-count-20261202/artifact-audit.json)
- `object-check.ps1` — PASS. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/object-check.log)
- `node .local/retained-pairs-20261202/desktop.cjs compact-summary-rollback` — exit 0.
- `node .local/retained-count-20261202/model-acp.mjs before json-summary read-edit 2` — exit 0. [ACP replay](D:/CodeBuddy-v1/.local/retained-count-20261202/read-edit/json-summary/round-2-before-1796188284990/result.json)

[ACP attempts](D:/CodeBuddy-v1/.local/retained-count-20261202/summary.json) · [Compare-Object](D:/CodeBuddy-v1/.local/retained-count-20261202/key-collections.json) · [PowerShell](D:/CodeBuddy-v1/.local/retained-check-20261202/powershell-object-count.json) · [settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs)
