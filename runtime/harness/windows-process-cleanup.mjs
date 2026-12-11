// Accidental-cleanup guard, not a security boundary for arbitrary native code.
// Install in the existing shell so the native Jobs service remains the owner of
// background processes. Compile the Win32 helper only if cleanup is requested.
export const windowsProcessCleanup = String.raw`
function Initialize-CodeBuddyProcessCleanup {
  if ('CodeBuddy.ProcessCleanup' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace CodeBuddy {
  public static class ProcessCleanup {
    [StructLayout(LayoutKind.Sequential)] struct BasicInfo {
      public IntPtr ExitStatus, Peb, Affinity, Priority, ProcessId, ParentId;
    }
    [DllImport("kernel32.dll", SetLastError=true)] static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetProcessTimes(SafeProcessHandle h, out long created, out long exited, out long kernel, out long user);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(SafeProcessHandle h, int kind, out BasicInfo info, int size, out int returned);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(SafeProcessHandle h, uint code);
    static SafeProcessHandle Open(int pid, bool terminate) {
      var h = OpenProcess(0x1000u | (terminate ? 1u : 0u), false, pid);
      if (h.IsInvalid) { h.Dispose(); throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot inspect process " + pid); }
      return h;
    }
    static long Created(SafeProcessHandle h) {
      long created, exited, kernel, user;
      if (!GetProcessTimes(h, out created, out exited, out kernel, out user)) throw new Win32Exception(Marshal.GetLastWin32Error());
      return created;
    }
    static bool Owned(SafeProcessHandle target, int targetId, int rootId, long rootCreated) {
      if (targetId == rootId) return false;
      var retained = new List<SafeProcessHandle>();
      var seen = new HashSet<int>();
      try {
        var current = target;
        long childCreated = Created(current);
        for (;;) {
          BasicInfo info; int size;
          if (NtQueryInformationProcess(current, 0, out info, Marshal.SizeOf<BasicInfo>(), out size) != 0) return false;
          int parentId = checked((int)info.ParentId.ToInt64());
          if (parentId == rootId) return childCreated >= rootCreated;
          if (parentId <= 0 || !seen.Add(parentId)) return false;
          var parent = Open(parentId, false); retained.Add(parent);
          long parentCreated = Created(parent);
          // A recycled parent PID is not an ownership link.
          if (parentCreated > childCreated || parentCreated < rootCreated) return false;
          childCreated = parentCreated; current = parent;
        }
      } finally { foreach (var h in retained) h.Dispose(); }
    }
    public static void Stop(int[] ids, long[] expectedCreation, bool terminate) {
      var handles = new List<SafeProcessHandle>();
      try {
        int root = Process.GetCurrentProcess().Id;
        using (var rootHandle = Open(root, false)) {
          long rootCreated = Created(rootHandle);
          for (int i=0; i<ids.Length; i++) {
            var h = Open(ids[i], true); handles.Add(h);
            if ((expectedCreation[i] != 0 && expectedCreation[i] != Created(h)) || !Owned(h, ids[i], root, rootCreated))
              throw new InvalidOperationException("Process cleanup refused: PID " + ids[i] + " is outside this shell execution or its identity changed. No process was stopped. Use job_output/job_kill for an owned background job; choose another port for an unknown process.");
          }
          // Validate the entire batch before effects. Retained handles prevent
          // a recycled PID from redirecting termination to a different process.
          if (terminate) foreach (var h in handles)
            if (!TerminateProcess(h, 1)) throw new Win32Exception(Marshal.GetLastWin32Error(), "Owned process termination failed");
        }
      } finally { foreach (var h in handles) h.Dispose(); }
    }
  }
}
'@
}
function Stop-Process {
  [CmdletBinding(SupportsShouldProcess=$true, DefaultParameterSetName='Id')]
  param(
    [Parameter(Mandatory=$true,Position=0,ParameterSetName='Id',ValueFromPipelineByPropertyName=$true)][int[]]$Id,
    [Parameter(Mandatory=$true,ParameterSetName='Name',ValueFromPipelineByPropertyName=$true)][string[]]$Name,
    [Parameter(Mandatory=$true,ParameterSetName='Input',ValueFromPipeline=$true)][System.Diagnostics.Process[]]$InputObject,
    [switch]$Force, [switch]$PassThru
  )
  begin { $cbCleanupTargets = [Collections.Generic.List[System.Diagnostics.Process]]::new() }
  process {
    $cbResolved = switch ($PSCmdlet.ParameterSetName) {
      'Id' { Microsoft.PowerShell.Management\Get-Process -Id $Id -ErrorAction Stop }
      'Name' { Microsoft.PowerShell.Management\Get-Process -Name $Name -ErrorAction Stop }
      'Input' { $InputObject }
    }
    foreach ($cbProcess in $cbResolved) { $cbCleanupTargets.Add($cbProcess) }
  }
  end {
    if ($cbCleanupTargets.Count -eq 0) { return }
    Initialize-CodeBuddyProcessCleanup
    $cbIds = [int[]]@($cbCleanupTargets | ForEach-Object { $_.Id })
    $cbCreated = [long[]]@($cbCleanupTargets | ForEach-Object { $_.StartTime.ToUniversalTime().ToFileTimeUtc() })
    [CodeBuddy.ProcessCleanup]::Stop($cbIds, $cbCreated, $false)
    if ($PSCmdlet.ShouldProcess(($cbIds -join ','), 'Stop owned processes')) {
      [CodeBuddy.ProcessCleanup]::Stop($cbIds, $cbCreated, $true)
      if ($PassThru) { $cbCleanupTargets }
    }
  }
}
function taskkill {
  $cbIds = [Collections.Generic.List[int]]::new()
  $cbNames = [Collections.Generic.List[string]]::new()
  for ($cbIndex=0; $cbIndex -lt $args.Count; $cbIndex++) {
    switch ($args[$cbIndex].ToUpperInvariant()) {
      '/F' { }
      '/PID' { if (++$cbIndex -ge $args.Count) { throw 'taskkill /PID requires an ID' }; $cbIds.Add([int]$args[$cbIndex]) }
      '/IM' { if (++$cbIndex -ge $args.Count) { throw 'taskkill /IM requires a name' }; $cbNames.Add([IO.Path]::GetFileNameWithoutExtension($args[$cbIndex])) }
      default { throw 'Use Stop-Process for children of this execution, or job_kill for an owned background process tree. Unsupported taskkill option; no process stopped.' }
    }
  }
  $cbTargets = @(
    if ($cbIds.Count) { Microsoft.PowerShell.Management\Get-Process -Id $cbIds.ToArray() -ErrorAction Stop }
    if ($cbNames.Count) { Microsoft.PowerShell.Management\Get-Process -Name $cbNames.ToArray() -ErrorAction Stop }
  )
  if (!$cbTargets.Count) { throw 'taskkill requires /PID or /IM; no process stopped.' }
  $cbTargets | Stop-Process -Force -ErrorAction Stop
  $global:LASTEXITCODE = 0
}
function taskkill.exe { taskkill @args }
`;
