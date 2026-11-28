# Exit before Windows updates

The installer checks applications and workers under the selected installation directory. Other installations and source previews do not block it. An unknown executable path fails closed.

Interactive installs offer exit and continue, recheck, return to CodeBuddy, and postpone. Detection repeats every two seconds and installation continues once all target processes exit. After thirty seconds, the dialog explains application confirmation and manual exit without forcing termination. Canceling the wait neither revokes an already dispatched exit request nor continues installation.

The target executable forwards `--codebuddy-exit-for-update` through the existing single-instance handoff. The desktop verifies its executable path and invokes normal shutdown, retaining task confirmation, draft flushing and runtime cleanup. Development and other-installation instances reject the request. A request that acquires the lock exits immediately instead of opening a new chat.

Older versions may ignore the argument; manual exit remains available. Workers alone never cause a new app launch. Silent installation never requests shutdown. The final `PrepareToInstall` check still protects against processes starting after the interactive check.

Validation: `node --test scripts/installer-update-exit.test.cjs scripts/installer-ui.test.cjs`, desktop `installerExit.test.ts`, and type checking. Native fixtures cover cancel, graceful requests, manual exit, legacy non-response, workers and unrelated installations. Fixture acceptance is not a full product upgrade; that requires a new package containing both changes.

References: [Inno Setup](https://jrsoftware.org/ishelp/topic_setup_closeapplications.htm), [Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications). Existing shutdown ownership is preserved; forced termination is not enabled.
