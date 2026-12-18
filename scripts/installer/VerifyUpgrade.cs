// Read-only installer worker. Only the bundled manifest supplies filenames.
// The old index can exclude files from reuse, never add a new path to read.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

internal static class VerifyUpgrade
{
    [DllImport("kernel32.dll")]
    static extern bool GetFileTime(SafeFileHandle file, IntPtr created, IntPtr accessed, out long written);

    static string Verify(string root, string entry, HashSet<string> owned, SHA256 sha)
    {
        string relative = entry.Substring(65);
        if (!owned.Contains(relative)) return null;
        string file = Path.GetFullPath(Path.Combine(root, relative));
        if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
        try {
            const FileAttributes excluded = FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Offline;
            if ((File.GetAttributes(file) & excluded) != 0) return null;
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, FileOptions.SequentialScan)) {
                long time;
                if (stream.Length > Int32.MaxValue || !GetFileTime(stream.SafeFileHandle, IntPtr.Zero, IntPtr.Zero, out time))
                    return null;
                var hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
                if (String.Compare(entry, 0, hash, 0, 64, StringComparison.OrdinalIgnoreCase) != 0) return null;
                return String.Format(CultureInfo.InvariantCulture, "{0}:{1}:{2}", (int)(time >> 32), (int)time, stream.Length);
            }
        } catch (IOException) { return null; }
          catch (UnauthorizedAccessException) { return null; }
    }

    static int Main(string[] args)
    {
        try {
            var dir = AppDomain.CurrentDomain.BaseDirectory;
            string root = Path.GetFullPath(args[0]).TrimEnd('\\') + "\\";
            Console.WriteLine(0);
            var entries = File.ReadAllLines(Path.Combine(dir, "package-sha256.txt"));
            var owned = new HashSet<string>(File.ReadAllLines(Path.Combine(root, @"resources\installed-files.txt")),
                                            StringComparer.OrdinalIgnoreCase);
            var stop = Path.Combine(dir, "cancel.verify");
            int done = 0;
            var timer = Stopwatch.StartNew();
            var stamps = new string[entries.Length];
            // Keep independent reads in flight on high-latency storage without
            // flooding the drive or allocating a hash provider for every file.
            var options = new ParallelOptions { MaxDegreeOfParallelism = 4 };
            Parallel.For(0, entries.Length, options, () => SHA256.Create(), (i, loop, sha) => {
                if (i % 32 == 0 && File.Exists(stop)) { loop.Stop(); return sha; }
                stamps[i] = Verify(root, entries[i], owned, sha);
                lock (timer) {
                    ++done;
                    if (timer.ElapsedMilliseconds >= 100 || done == entries.Length) {
                        Console.WriteLine(done);
                        timer.Restart();
                    }
                }
                return sha;
            }, sha => sha.Dispose());
            if (done != entries.Length) return 2;
            // Only progress travels over stdout. Thousands of per-file script
            // callbacks would keep the wizard busy draining the pipe.
            using (var file = new FileStream(Path.Combine(dir, "verified-files.txt"),
                                             FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var output = new StreamWriter(file, System.Text.Encoding.UTF8)) {
                for (int i = 0; i < stamps.Length; ++i)
                    if (stamps[i] != null) output.WriteLine(entries[i].Substring(65) + ":" + stamps[i]);
            }
            return 0;
        } catch (Exception) {
            // Any worker failure makes Setup copy the complete payload.
            return 1;
        }
    }
}
