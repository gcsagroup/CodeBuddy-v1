import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixtures/agent-member-harness.mjs';

test('agent editor consumes toolbox availability and never invents MCP connection readiness', async t => {
  const f=await fixture(t);
  f.host.library.skillRequest=async action=>{
    assert.equal(action,'list');
    return {skills:[
      {name:'installed',description:'Installed document',enabled:true,scope:'shared',availability:'available'},
      {name:'disabled',enabled:false,scope:'shared',availability:'pending'},
      {name:'shadowed',enabled:true,scope:'shared',availability:'shadowed'},
    ]};
  };
  f.host.settings.extensions=async()=>[
    {enabled:true,extension:{type:'streamable_http',name:'configured',uri:'http://127.0.0.1:1/mcp'}},
    {enabled:false,extension:{type:'streamable_http',name:'disabled',uri:'http://127.0.0.1:2/mcp'}},
  ];
  const catalog=await f.request('_codebuddy/agents/catalog');
  assert.equal(catalog.skills.find(x=>x.name==='installed').source,'toolbox');
  assert.equal(catalog.skills.find(x=>x.name==='disabled').disabled,true);
  assert.ok(!catalog.skills.some(x=>x.name==='shadowed'));
  assert.ok(catalog.skills.filter(x=>x.roleOnly).every(x=>x.source==='bundled-role'));
  assert.deepEqual(catalog.mcpServers.map(x=>[x.name,x.availability,x.disabled]),[['configured','configured',false],['disabled','disabled',true]]);
  assert.ok(!catalog.mcpServers.some(x=>x.availability==='ready'));
});
