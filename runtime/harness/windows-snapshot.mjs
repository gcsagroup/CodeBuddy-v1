import { createRequire } from 'node:module';
import path from 'node:path';

// Loaded only after a real Windows rename denial. Reuse the Harness Win32
// bindings. The source has already been flushed and closed by the store.
const require = createRequire(import.meta.resolve('@deepseek-ai/dsh-win32-process'));
const koffi = require('koffi');
const dll = koffi.load('kernel32.dll');
const open = dll.func('__stdcall', 'CreateFileW', 'intptr_t',
  ['str16', 'uint32', 'uint32', 'void *', 'uint32', 'uint32', 'intptr_t']);
const set = dll.func('__stdcall', 'SetFileInformationByHandle', 'int',
  ['intptr_t', 'uint32', 'void *', 'uint32']);
const close = dll.func('__stdcall', 'CloseHandle', 'int', ['intptr_t']);

// FILE_RENAME_INFO, FileRenameInfoEx. Existing readers retain the previous
// file. No unlink, in-place overwrite or IGNORE_READONLY_ATTRIBUTE fallback.
// https://learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_rename_information
export function replaceSharedSnapshot(source, target) {
  const name = Buffer.from(path.resolve(target), 'utf16le');
  const offset = 2 * koffi.sizeof('intptr_t') + 4; // flags, aligned HANDLE, byte length
  const info = Buffer.alloc(offset + name.length + 2);
  info.writeUInt32LE(1 | 2); // REPLACE_IF_EXISTS | POSIX_SEMANTICS
  info.writeUInt32LE(name.length, offset - 4);
  name.copy(info, offset);
  const handle = open(path.toNamespacedPath(path.resolve(source)), 0x10000, 7, null, 3, 0x00200000, 0);
  if (handle === -1 || handle === -1n) return false;
  try { return !!set(handle, 22, info, info.length); }
  finally { close(handle); }
}
