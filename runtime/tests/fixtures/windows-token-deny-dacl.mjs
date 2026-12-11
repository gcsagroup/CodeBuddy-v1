// Only this disposable fixture process changes its own TokenDefaultDacl.
// The original descriptor is restored before exit; no filesystem ACL is edited.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
await import('../../harness/windows-acl-contract.mjs');
const require = createRequire(new URL('../../harness/package.json', import.meta.url));
const { AclSandbox, workspaceWriteSid } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-sandbox-windows-acl')));
const koffi = createRequire(require.resolve('@deepseek-ai/dsh-win32-process'))('koffi');
const kernel = koffi.load('kernel32.dll'), advapi = koffi.load('advapi32.dll');
const bind = (dll, name, type, args) => dll.func('__stdcall', name, type, args);
const pointer = b => koffi.decode(b, 'void *'), slot = () => Buffer.alloc(8);
const error = bind(kernel, 'GetLastError', 'uint32', []);
const close = bind(kernel, 'CloseHandle', 'int', ['void *']);
const free = bind(kernel, 'LocalFree', 'void *', ['void *']);
const get = bind(advapi, 'GetTokenInformation', 'int', ['void *', 'uint32', 'void *', 'uint32', 'void *']);
const set = bind(advapi, 'SetTokenInformation', 'int', ['void *', 'uint32', 'void *', 'uint32']);
const tokenSlot = slot();
assert.ok(bind(advapi, 'OpenProcessToken', 'int', ['void *', 'uint32', 'void *'])(
  bind(kernel, 'GetCurrentProcess', 'void *', [])(), 0x88, tokenSlot), `OpenProcessToken ${error()}`);
const token = pointer(tokenSlot);
function info(handle, type) {
  const size = Buffer.alloc(4); get(handle, type, null, 0, size);
  const bytes = Buffer.alloc(size.readUInt32LE());
  assert.ok(get(handle, type, bytes, bytes.length, size), `GetTokenInformation ${error()}`);
  return bytes;
}
function daclText(handle) {
  const value = info(handle, 6), sd = Buffer.alloc(40), text = slot();
  assert.ok(bind(advapi, 'InitializeSecurityDescriptor', 'int', ['void *', 'uint32'])(sd, 1));
  assert.ok(bind(advapi, 'SetSecurityDescriptorDacl', 'int', ['void *', 'int', 'void *', 'int'])(sd, 1, pointer(value), 0));
  assert.ok(bind(advapi, 'ConvertSecurityDescriptorToStringSecurityDescriptorW', 'int', ['void *', 'uint32', 'uint32', 'void *', 'void *'])(sd, 1, 4, text, null));
  try { return koffi.decode(text, 'str16'); } finally { free(pointer(text)); }
}
const original = info(token, 6), originalText = daclText(token);
const userInfo = info(token, 1), userText = slot();
assert.ok(bind(advapi, 'ConvertSidToStringSidW', 'int', ['void *', 'void *'])(pointer(userInfo), userText));
const user = koffi.decode(userText, 'str16'); free(pointer(userText));
const descriptor = slot();
const fixtureDacl = `D:(D;;0x100;;;${user})(A;;GA;;;BA)(A;;GA;;;SY)`;
assert.ok(bind(advapi, 'ConvertStringSecurityDescriptorToSecurityDescriptorW', 'int', ['str16', 'uint32', 'void *', 'void *'])(fixtureDacl, 1, descriptor, null));
let sandbox, result;
try {
  const present = Buffer.alloc(4), acl = slot(), defaulted = Buffer.alloc(4);
  assert.ok(bind(advapi, 'GetSecurityDescriptorDacl', 'int', ['void *', 'void *', 'void *', 'void *'])(pointer(descriptor), present, acl, defaulted));
  assert.ok(present.readUInt32LE() && pointer(acl));
  assert.ok(set(token, 6, acl, acl.length), `Set fixture TokenDefaultDacl ${error()}`);
  const before = daclText(token), mode = process.argv[2];
  assert.ok(['read-only', 'workspace-write'].includes(mode));
  sandbox = new AclSandbox({ mode, writableDirs: [], tempDir: null, manageDacls: false,
    ...(mode === 'workspace-write' ? { writeSid: workspaceWriteSid(process.cwd()) } : {}) });
  await sandbox.init();
  const after = daclText(sandbox.token);
  const deny = before.match(/\(D;[^)]*\)/g);
  assert.ok(deny?.length);
  for (const ace of deny) assert.ok(after.includes(ace), 'The explicit deny must survive the native merge');
  assert.ok(after.includes(`(A;OICI;FA;;;${user})`), 'The current TokenUser grant must be present');
  assert.ok(after.includes('(A;;GA;;;BA)') && after.includes('(A;;GA;;;SY)'));
  if (mode === 'workspace-write') assert.doesNotMatch(after, /\(A;[^)]*;(?:GA|FA|GW);;;(?:WD|S-1-5-5-\d+-\d+)\)/);
  result = { mode, explicitDenyPreserved: true, tokenUserGranted: true, existingGrantsPreserved: true };
} finally {
  try { sandbox?.dispose(); } finally {
    try {
      assert.ok(set(token, 6, original, original.length), `Restore fixture TokenDefaultDacl ${error()}`);
      assert.equal(daclText(token), originalText);
    } finally { free(pointer(descriptor)); close(token); }
  }
}
console.log(JSON.stringify({ ...result, fixtureTokenRestored: true }));
