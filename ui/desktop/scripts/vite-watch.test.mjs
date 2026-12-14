import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer, loadConfigFromFile } from 'vite';

test('renderer watches source changes but ignores generated acceptance artifacts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-watch-'));
  let server;
  try {
    const paths = ['src/view.tsx', 'playwright-report/index.html', 'test-results/result.json', '.local/evidence.json', 'out/build.html'];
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
    assert.deepEqual(changed.filter(path=>!path.endsWith('/src/view.tsx')), [], 'generated reports must not trigger renderer reloads');
  } finally {
    await server?.close();
    await rm(root,{recursive:true,force:true});
  }
});
