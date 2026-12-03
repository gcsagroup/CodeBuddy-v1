# Import Codex / Claude rules

The page automatically discovers user-level files in `CODEX_HOME` and `~/.codex` (nonempty `AGENTS.override.md` before `AGENTS.md`), and `CLAUDE_CONFIG_DIR` and `~/.claude` (`CLAUDE.md`). Identical directories are scanned once. **Import and enable** preserves current rules and drafts, saves immediately, and avoids appending identical text again. Start a new chat to use the saved rules. Preview and rescan remain available.

Discovery reads only these known files, never traverses projects or the disk, and never reads credentials. Source files remain unchanged. Errors and the 256 KB size limit are shown per file. Manual selection remains available. This is a copy, not continuous synchronization; `@file` imports and Claude `rules/` directories are not expanded.

References: [Codex](https://developers.openai.com/codex/guides/agents-md/), [Claude](https://code.claude.com/docs/en/memory). No third-party code or dependencies were added.

Open Settings → Behavior & responses → CodeBuddy rules and choose a rule file. Supported files: Codex `AGENTS.md` / `AGENTS.override.md` and Claude `CLAUDE.md`, in UTF-8, up to 256 KB.

Preview, append to the editor, review, then save. Existing drafts are preserved; cancel leaves them unchanged. Reopen to verify persistence. Source files are never modified. An external target-file change detected before saving produces a conflict warning.

Manual file selection is also a one-time text copy, not automatic synchronization. Rules saved here are global: review project-only instructions before importing. `@file` references, directory scopes and other products' tool configuration are not expanded or translated.
