# Source integration acceptance, 2026-11-29

Workspace: D:/CodeBuddy-v1. Branch: codex/integrate-streaming-navigation-20261128. Base: 73e5718ac192bdaad5fd4b001adadcf7eb952cb4. Merged source: 927e87e65be0afffadaada0eb049155175d29192. Both authority-document sections and local installer changes were retained; no new textual conflict occurred.

Desktop testing exposed a paused queue with no visible recovery action after editing. Added paused status and Resume queue using the existing server operation, disabled while editing. Resuming preserves order and does not interrupt the active task. Also corrected browser-global lint declarations and a Hook dependency expression.

Existing Node 24.22.1: frontend 586 tests across 24 files passed; final queue suite 71 passed, overlapping that count. Runtime 131 passed; the previously missing real TypeScript fixture passed separately. The remaining conditional child is exercised by its parent. Media/voice 92, workspace/sandbox 12, and native installer fixtures 8 passed. Final typecheck, scoped ESLint, i18n consistency/locale validation and diff checks exited 0.

With user authorization, the existing preparation script downloaded pinned TypeScript 5.9.3 and typescript-language-server 5.1.3 and checked SHA-512, licenses and entrypoints. The real prepared-pair test exercised overview, definition and references. Generated payloads are excluded from Git.

Real Windows UI testing used start-preview.ps1 from this workspace with an isolated profile and the Meta Tunnel adapter Up. Completed long responses, tables/code, steering, input clearing, queue editing/recovery, automatic follow-up and cancellation. The model returned STEER_ACCEPT_OK, QUEUE_EDIT_ACCEPT_OK and AUTO_QUEUE_OK. Persistent history confirms completion and cancellation. Session: 111ae4a5-26d8-4f24-ac40-0f1328bfa64d. Evidence: .local/integration-20261128/desktop-evidence.json and adjacent test logs. An isolated provider fixture missing displayName was corrected; operations interrupted by HMR were repeated and not counted as passing.

Scope: source integration only. Native installer fixtures do not establish full packaged-product upgrade acceptance. macOS and arbitrary mixed-language projects were not tested. Test profiles, caches and unrelated reports are excluded. Exact additional commands are documented in the Simplified Chinese companion report.
