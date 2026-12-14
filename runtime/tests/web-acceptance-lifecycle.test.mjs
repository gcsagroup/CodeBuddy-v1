import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Exercise node:test's real failure/timeout teardown, not a manually invoked hook.
test('browser fixture reclaims only its contexts after pass, failure and slow creation timeout', () => {
  const helper = new URL('../harness/skills/web-acceptance/test-page.mjs', import.meta.url).href;
  const source = `
    import test, {after} from 'node:test';
    import assert from 'node:assert/strict';
    import {testPage} from ${JSON.stringify(helper)};
    const owned = new Set(), unrelated = {closed:false};
    let serial=0;
    const browser={async newContext(){
      const id=++serial;
      await new Promise(r=>setTimeout(r,id===3?50:1));
      owned.add(id);
      return {newPage:async()=>({}),close:async()=>{owned.delete(id);}};
    }};
    test('pass',async t=>{await testPage(t,browser);});
    test('assertion fails',async t=>{await testPage(t,browser);assert.fail('intentional assertion');});
    test('creation times out',{timeout:10},async t=>{await testPage(t,browser);});
    after(()=>{console.log('RESOURCE_STATE='+JSON.stringify({owned:owned.size,unrelatedClosed:unrelated.closed}));});
  `;
  const child = spawnSync(process.execPath, ['--input-type=module'], { input: source, encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 1, child.stdout + child.stderr);
  assert.match(child.stdout, /intentional assertion/);
  assert.match(child.stdout, /timed out/);
  assert.match(child.stdout, /RESOURCE_STATE={"owned":0,"unrelatedClosed":false}/);
});
