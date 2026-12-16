'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {promisify}=require('node:util');
const run=promisify(require('node:child_process').execFile);
const {once}=require('node:events');
const {permittedRoot,claudePath,windowsCandidate}=require('./platform.cjs');
const {install}=require('./install-skill.cjs');

test('Windows local project paths and file rules',()=>{
  const home='C:\\Users\\test';
  const allowed=root=>permittedRoot(root,home,path.win32);
  assert.ok(allowed(home+'\\my app\\项目'));
  assert.equal(claudePath(home+'\\my app'),'/'+'c/Users/test/my app');
  for(const bad of [home,home+'ing\\src',home+'\\.ssh',home+'\\AppData\\Local',home+'\\src:stream',
    home+'\\bad.','D:\\work','\\\\server\\share','C:src',home+'\\..\\other'])assert.equal(allowed(bad),false,bad);
});
test('Windows process candidates leave unverified folders unset',()=>{
  const sample=file=>windowsCandidate({file,pid:123,start:456})[0];
  assert.equal(sample('C:\\Apps\\Antigravity.exe').agent,'agy');
  assert.equal(sample('C:\\bin\\codex.exe').kind,'CLI');
  assert.equal(sample('C:\\Program Files\\WindowsApps\\OpenAI.Codex_1\\app\\Codex.exe').kind,'桌面端');
  assert.equal(sample('C:\\app-server-daemon\\codex.exe'),undefined);
  assert.equal(sample('C:\\bin\\other.exe'),undefined);
});
test('shared skill install is repeatable and never overwrites a conflict',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'agentpass-links-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const links=install(home);
  assert.deepEqual(install(home),links);
  assert.equal(fs.realpathSync(links[0]),fs.realpathSync(links[1]));
  fs.unlinkSync(links[1]);fs.mkdirSync(links[1]);
  assert.throws(()=>install(home),/Another AgentPass/);
});
test('skill calls local AgentPass and respects stale previews and cancellation',async t=>{
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'agentpass-skill-')));
  const root=path.join(home,'project space');
  fs.mkdirSync(root);
  const {createServer}=require('./server.cjs');
  let prompts=0;
  const store=require('./directory.cjs').directoryStore(home,async()=>{prompts++;return false;});
  const server=createServer(async()=>[],Date.now,store);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.close();fs.rmSync(home,{recursive:true,force:true});});
  const port=String(server.address().port);
  const helper=path.join(install(home)[0],'scripts','agentpass.cjs');
  async function call(...args){
    const {stdout}=await run(process.execPath,[helper,...args],{env:{...process.env,AGENTPASS_PORT:port},timeout:30000});
    return JSON.parse(stdout);
  }
  assert.equal((await call('start')).url,'http://127.0.0.1:'+port);
  assert.equal((await call('status',root)).root,root);
  assert.equal((await call('compare',root)).length,3);
  const args=[root,'claude','strict'];
  const view=await call('preview',...args);
  assert.ok(view.changed);
  await assert.rejects(call('apply',...args,'0'.repeat(64)),/stale/);
  assert.equal(prompts,0);
  assert.deepEqual(await call('apply',...args,view.version),{cancelled:true});
  assert.equal(prompts,1);
  await assert.rejects(call('revoke',root,'claude'),/No matching/);
  assert.deepEqual(fs.readdirSync(root),[]);
});
test('Windows bridge transports Unicode as data and discovers local processes',{skip:process.platform!=='win32'},async()=>{
  const {shell,readInput,windowsProcesses}=require('./platform.cjs');
  const input='项目 $home & "example"';
  assert.equal(await shell('Write-Output ('+readInput+')',input),input);
  assert.ok(Array.isArray(await windowsProcesses()));
});
test('temporary preset round trip for all three agents',t=>{
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'agentpass-platform-')));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,'project space');
  fs.mkdirSync(root);
  const cli=path.join(home,'.gemini','antigravity-cli');
  fs.mkdirSync(cli,{recursive:true});
  fs.writeFileSync(path.join(cli,'settings.json'),'{}');
  const store=require('./directory.cjs').directoryStore(home,async()=>true);
  return (async()=>{
    for(const agent of ['claude','codex','agy']){
      const spec={root,agent,level:'strict'};
      const view=store.preview(spec);
      assert.equal((await store.apply({...spec,version:view.version})).ok,true);
      const [entry]=store.recovery();assert.ok(entry.eligible);
      assert.equal(entry.state,'配置已核对');
      assert.equal((await store.apply({id:entry.id,revision:entry.revision},true)).ok,true);
      assert.deepEqual(store.list(),[]);
    }
  })();
});
