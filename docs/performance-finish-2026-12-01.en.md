# Performance follow-up and installer retention investigation, 2026-12-01

Status: a local defect is fixed and verified; the overall performance objectives remain unmet.

Source: `D:\CodeBuddy-v1`, branch `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`. There were 178 dirty entries at entry and before writing these reports. Existing changes were preserved. No commits, pushes, dependency installation or release. Product checks used this worktree's official preview launcher with an isolated profile, not the installed application.

## Changes and automated checks

`ToolCallExpandable.tsx` no longer mounts CollapsibleContent for never-opened rows, avoiding Radix layout measurements of hidden content. Existing state behavior remains after first expansion. SHA256: `361916a5b8bf25a1ba1d12c4d7017278f5eaba20a8ea90a662ca19a3ce06c7bd`.

Two lines in `main-conversation.test.mjs` assert rejection of an unpersisted session, then persist the ordinary session before checking its tools. Actual permission enforcement was not weakened. No changes to discovery, startup configuration, model prompts, upstream Harness or installer code were made in this follow-up.

Checks used the existing Node 24.20.0. The [Simplified Chinese report](performance-finish-2026-12-01.zh-CN.md) records exact commands and targets. The initial 11-file backend run passed 79/80, exit 1; after correcting the fixture, the affected main-conversation file passed 6/6, exit 0. This was not one entirely green run. The final four affected component files passed 142/142, exit 0; BaseChat/ConversationTimeline separately passed 29/29. An earlier four-file run passed 174/175, with the hundred-tool timeout subsequently covered by the final suite. TypeScript, targeted ESLint and scoped diff checks exited 0.

The hundred-tool component case previously timed out after 17.77 seconds alone; after the fix it took 1.22 seconds alone and 0.712 seconds in the final suite. These are test observations, not desktop speedup factors. An initial test run produced no result for approximately 114 seconds; only its owned processes were stopped. Another chat's Vitest was left untouched.

## Product observations and remaining gaps

Evidence: `.local/performance-finish-20261201/`. No model calls. The long isolated conversation had about 2514 messages; the short one had 60. One run measured 44.220 seconds to usable desktop, 4.356 seconds to first history open, 4.223 seconds to refresh and 0.750 seconds to reopen. One sample is not a causal comparison against an older median. Another startup took roughly 158 seconds; its cause is unconfirmed. Preparation measured SDK compilation at 7.296 seconds and language resources at 1.345 seconds, running concurrently for 7.296 seconds total. Caching the shorter step was not presented as critical-path improvement.

Sixty long/short conversation cycles performed 120 opens. After GC at cycles 20/40/60, JS heap was 93,392,376 / 92,844,952 / 92,441,576 bytes; DOM nodes stayed at 1403 and listeners at 840. Cycle zero cached only one conversation and is not directly comparable. No continued accumulation appeared in this run; multi-day leak freedom is unproven.

Timeline keyboard focus, earlier-message navigation, scrolling and search passed. The combined script exited 1 on a selector that matched a cached conversation; it is not an overall PASS. Subsequent fixture checks corrected receipt visibility, an incorrect expectation that every virtualized row must mount simultaneously, and a label/container selector mismatch. Final `accept-tools-receipt.cjs` exited 0: real Electron interaction reached 100 unique records, opened an individual receipt, collapsed and reopened the group, with no page errors. Group expansion was observed at about 850 ms. See `tools-acceptance.json/png`. The preview window closed normally and its launcher exited 0.

The last valid model comparison remains the older batch: JSON 26.88→24.51 seconds and 55609→29198 tokens; code repair 18.94→23.37 seconds and 56309→51691 tokens. Combined tokens decreased approximately 27.7%, but latency increased approximately 4.5%. Offline review still shows environment probing and repeated verification. No fresh model improvement was established. Authorized call allowances were exhausted; no extra calls or original benchmark reruns occurred. Startup variance, redundant steps, consistent task latency and multi-day memory remain open.

## Installer executable cannot be deleted

The screenshot shows an executable deletion blocked by file use, not application uninstall failure. Read-only inspection found the same-named Desktop installer PID 1412 and its temporary child PID 27304 alive since 18:53:46, without visible main-window titles. Explorer in the screenshot shows a WeChat directory; identity with the live Desktop copy is unproven. The corresponding inner installer log reports success at 18:55:53 and deinitialization/log closure at 18:55:57, while the outer launcher remains alive.

The specific exit defect has not been isolated or reproduced. Current source already uses `nowait postinstall` and `DisableFinishedPage=yes`; [Inno's documentation](https://jrsoftware.org/ishelp/topic_setup_disablefinishedpage.htm) defines the latter as closing Setup after installation. No installer patch, rebuild, process termination, deletion, uninstall or installed-directory changes occurred. A temporary workaround requires verifying the exact path and completed installation before ending only the residual installer and deleting its executable; do not terminate CodeBuddy, Node or Electron indiscriminately. Evidence: `installer-retention.json`.
