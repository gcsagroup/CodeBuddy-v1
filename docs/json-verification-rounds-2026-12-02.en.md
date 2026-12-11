# JSON verification and retained configuration

## Decision and measurement

Retained the Windows startup and conversation changes and restored the earlier built-in system prompt. Existing custom instructions keep their precedence. The original and final model-side sources match. At the user’s request the final column reuses the three matching live receipts. The preceding delivery and original were interleaved. Each discarded candidate received three subsequent live runs without retries at the task level. Timing covers session/prompt to completion and token totals include titling. All runs used the same fixture, inherited project instructions, desktop ACP agent, max effort, 32,000 output limit and deepseek-v4.1-flash:1017.

| Round | Configuration | Task (s) | Tokens | Tools in execution order |
| --- | --- | ---: | ---: | --- |
| 1 | Previous delivery | 9.122 | 27,871 | read → write → pwsh |
| 1 | Original / final | 9.919 | 27,846 | read → write → pwsh |
| 1 | Compact candidate | 23.371 | 63,089 | read → pwsh → write → pwsh → pwsh → pwsh → read |
| 1 | PowerShell candidate | 12.384 | 28,032 | read → write → pwsh |
| 2 | Previous delivery | 9.653 | 27,639 | read → write → pwsh |
| 2 | Original / final | 9.658 | 27,809 | read → write → pwsh |
| 2 | Compact candidate | 10.147 | 27,460 | read → write → pwsh |
| 2 | PowerShell candidate | 11.520 | 27,186* | read → write → pwsh |
| 3 | Previous delivery | 16.292 | 37,421 | read → pwsh → pwsh → pwsh |
| 3 | Original / final | 13.140 | 35,303 | read → write → pwsh → pwsh |
| 3 | Compact candidate | 18.453 | 36,670 | read → pwsh → pwsh → pwsh |
| 3 | PowerShell candidate | 33.029 | 47,942 | read → pwsh → pwsh → pwsh → pwsh |

## What the traces show

The original/final performed one write per run. Its third run repeated verification after an overly strict runtime type check rejected valid Int64 values. The preceding delivery rewrote equivalent numbers once in round three. The compact candidate avoided equivalent writes but used seven tools in round one, including an existence check, a failed check, diagnosis, a corrected check and a final read. In PowerShell 7.6.9, PSObject.Properties.Count gave [1,1] for two fields. The PowerShell candidate used a dictionary in all three checks. In round three direct Compare-Object on the two key collections reported a mismatch; comparing the enumerated keys passed. All three writes in that run already encoded the required numeric values. The output was independently recomputed from the inputs with decimal arithmetic and checked for exact keys and JSON number types after each captured write.

In round two of the PowerShell candidate, two byte-identical model requests straddled a 502. The failed attempt returned no usage. The 27,186 tokens cover returned usage only; the total including that attempt is unknown. There were three tool calls. Within these small, separate batches, time differences include model service and transport variation.

## Final product check

19.873 s for a complete Windows development preview launch, 3.196 s to reload, 1.005 s to reopen, 0.729 s to reach the first turn in a 2,514-message conversation. The final desktop exited cleanly. This run measures development preview startup with an existing cache. [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-compact-summary-rollback.json)

## Source and evidence

No commits, pushes, installations or releases. Local working tree with pre-existing changes. The production delta from the preceding delivery is the single built-in default instruction in runtime/settings.mjs. Candidate tool changes were withdrawn. The original 600 benchmark attempts were preserved.

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · Node 24.20.0 · runtime SHA-256 `66521383b85b24358a5b725b22c17aa6b274f519223ffec64d6b3b5b6a1b61a4`

- `node --test --test-concurrency=1 runtime/tests/settings-runtime.test.mjs runtime/tests/shell-description.test.mjs runtime/harness/test/tool-discovery.test.mjs` — 39/39, exit 0. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/final-tests.log)
- `python .local/retained-count-20261202/artifact-audit.py` — 12/12, exit 0. [JSON](D:/CodeBuddy-v1/.local/retained-count-20261202/artifact-audit.json)
- `object-check.ps1` — PASS. [Log](D:/CodeBuddy-v1/.local/retained-count-20261202/object-check.log)
- `node .local/retained-pairs-20261202/desktop.cjs compact-summary-rollback` — exit 0.
- `node .local/retained-count-20261202/model-acp.mjs before json-summary read-edit 2` — exit 0. [ACP replay](D:/CodeBuddy-v1/.local/retained-count-20261202/read-edit/json-summary/round-2-before-1796188284990/result.json)

[ACP attempts](D:/CodeBuddy-v1/.local/retained-count-20261202/summary.json) · [Compare-Object](D:/CodeBuddy-v1/.local/retained-count-20261202/key-collections.json) · [PowerShell](D:/CodeBuddy-v1/.local/retained-check-20261202/powershell-object-count.json) · [settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs)
