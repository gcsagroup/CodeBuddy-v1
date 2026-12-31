import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer, loadConfigFromFile } from 'vite';

test('another Forge preview can clean .vite without removing a running preview preload', async () => {
  const load = async (target, command) => (await loadConfigFromFile({
    command, mode: command === 'serve' ? 'development' : 'production',
  }, resolve('vite.' + target + '.config.mts'))).config;
  const home = process.env.CODEBUDDY_HOME;
  try {
    const outputs = new Set();
    for (const profile of ['preview-a', 'preview-b']) {
      process.env.CODEBUDDY_HOME = resolve(profile);
      const output = resolve((await load('preload', 'serve')).build.outDir);
      assert.ok(output.startsWith(resolve('out') + sep));
      assert.equal(JSON.parse((await load('main', 'serve')).define.PREVIEW_PRELOAD_DIR), output);
      outputs.add(output);
    }
    assert.equal(outputs.size, 2);
    assert.equal((await load('preload', 'build')).build.outDir, '.vite/build');
    assert.equal((await load('main', 'build')).define.PREVIEW_PRELOAD_DIR, undefined);
  } finally {
    if (home === undefined) delete process.env.CODEBUDDY_HOME;
    else process.env.CODEBUDDY_HOME = home;
  }
});

test('renderer watches source changes but skips atomic write directories and generated artifacts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-watch-'));
  let server;
  try {
    const paths = ['src/view.tsx',
      'src/.view.tsx.1234.1ac0c6cf-59f3-4243-baac-59f66ea20afe.tmpdir/view.tsx.tmp',
      'playwright-report/index.html', 'test-results/result.json', '.local/evidence.json', 'out/build.html'];
    for (const file of paths) {
      await mkdir(join(root, file, '..'), {recursive:true});
      await writeFile(join(root, file), 'before');
    }
    const loaded = await loadConfigFromFile({command:'serve',mode:'test'}, resolve('vite.renderer.config.mts'));
    server = await createServer({...loaded.config, root, configFile:false, plugins:[],
      optimizeDeps:{noDiscovery:true,include:[]},
      server:{...loaded.config.server, port:0},
    });
    const changed=[];
    server.watcher.on('change', path=>changed.push(path.replaceAll('\\','/')));
    await server.listen();
    await delay(200);
    for (const file of paths) await writeFile(join(root,file),'after');
    for (let attempt=0;attempt<30 && !changed.some(path=>path.endsWith('/src/view.tsx'));attempt++) await delay(100);
    await delay(300);
    assert.ok(changed.some(path=>path.endsWith('/src/view.tsx')), 'source updates must still be watched');
    assert.deepEqual(changed.filter(path=>!path.endsWith('/src/view.tsx')), [], 'temporary writes and generated reports must not trigger renderer reloads');
  } finally {
    await server?.close();
    await rm(root,{recursive:true,force:true});
  }
});
