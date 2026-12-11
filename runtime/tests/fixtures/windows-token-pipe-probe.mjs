import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(new URL('../../harness/package.json', import.meta.url));
const koffi = createRequire(require.resolve('@deepseek-ai/dsh-win32-process'))('koffi');
const kernel = koffi.load('kernel32.dll');
const bind = (name, result, args) => kernel.func('__stdcall', name, result, args);
const read = Buffer.alloc(8), write = Buffer.alloc(8), count = Buffer.alloc(4);
const ptr = b => koffi.decode(b, 'void *');
const error = bind('GetLastError', 'uint32', []);
const close = bind('CloseHandle', 'int', ['void *']);
assert.ok(bind('CreatePipe', 'int', ['void *', 'void *', 'void *', 'uint32'])(read, write, null, 0), `CreatePipe: ${error()}`);
try {
  const bytes = Buffer.from('PIPE_OK'), received = Buffer.alloc(bytes.length);
  assert.ok(bind('WriteFile', 'int', ['void *', 'void *', 'uint32', 'void *', 'void *'])(ptr(write), bytes, bytes.length, count, null));
  assert.ok(bind('ReadFile', 'int', ['void *', 'void *', 'uint32', 'void *', 'void *'])(ptr(read), received, received.length, count, null));
  assert.equal(received.toString(), 'PIPE_OK');
} finally { close(ptr(read)); close(ptr(write)); }
console.log('ANONYMOUS_PIPE_OK');
