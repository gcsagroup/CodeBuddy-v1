# Pinned Windows PowerShell runtime

Windows x64 uses official PowerShell 7.6.10 LTS / .NET 10.0.15 through the existing profile pwshPath configuration instead of inheriting an arbitrary executable from the launcher's PATH. Native execution, permissions, jobs, cancellation, receipts and model selection are unchanged.

The Codex-private 7.7 / .NET 11 async named-pipe path failed under the restricted token. In the same token, 7.6.10 passed capture, binary redirection and Unicode while retaining outside-workspace write denial. This pins a supported MIT-licensed payload; it does not patch upstream .NET 11, introduce a pipe broker, expand access or replay commands. Costs include package size and LTS security maintenance.

Explicit preparation: `node scripts/prepare-powershell-runtime.cjs [--archive <official ZIP path>]`. It verifies SHA256 and uses existing Office Python, without global installation, PATH changes or replacing mismatched payloads. Identity is in runtime/assets/powershell-runtime.json; binaries in ignored runtime/assets/powershell/. Profile and staging validate the payload. Missing or damaged artifacts fail clearly, with no host fallback or implicit download. macOS is unaffected.

No session, Agent or permission-state migration. Restart to apply. Explicit custom executors retain SDK behavior; other versions are outside this payload guarantee. Roll back source/package, manifest and payload together. Checks cover redirection, owned-server inspection/termination, collaboration, Unicode and read-only/cross-session boundaries. Preparation is not project acceptance.

[Evidence and upstream references](windows-powershell-runtime.zh-CN.md)
