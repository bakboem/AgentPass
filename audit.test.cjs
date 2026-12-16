'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {directoryStore}=require('./directory.cjs');
const {windows,python,claudePath}=require('./platform.cjs');
function fixture(t,confirm=async()=>true){
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ap-native-')));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,'项目 A');
  fs.mkdirSync(root);
  const put=(name,data)=>{
    const file=path.join(home,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,typeof data==='string'?data:JSON.stringify(data));
    return file;
  };
  const backups=()=>fs.readdirSync(path.join(home,'.agentpass')).filter(f=>f.startsWith('revoked-'));
  return {home,root,put,store:directoryStore(home,confirm),backups};
}
test('audit discovers unmanaged folder records, distinguishes history and verifies Codex change',async t=>{
  const {home,root,store,put,backups}=fixture(t);
  const lost=path.join(root,'gone'),unused=path.join(root,'history');
  const desktop=windows?'AppData/Roaming/Claude':'Library/Application Support/Claude';
  put(desktop+'/claude_desktop_config.json',{preferences:{remoteFolderConsentMemory:[root],remoteChatFolderGrants:{privateID:{folders:[lost]}}}});
  put('.claude.json',{projects:{[unused]:{},[root]:{hasTrustDialogAccepted:true}}});
  const original='[projects.'+JSON.stringify(lost)+']\ntrust_level = "trusted" # keep\n[other]\nname="secret"\n';
  const file=put('.codex/config.toml',original);
  require('node:child_process').execFileSync(python(),['-I','-c',
    'import sqlite3,sys; db=sqlite3.connect(sys.argv[1]);db.execute("CREATE TABLE threads(cwd,updated_at,archived)");db.execute("INSERT INTO threads VALUES(?,1600000000,1)",(sys.argv[2],));db.commit()',path.join(home,'.codex/state_5.sqlite'),lost]);
  const {items,errors}=await store.audit([]);
  assert.deepEqual(errors,[]);
  assert.equal(items.length,4);
  assert.ok(!JSON.stringify(items).match(/secret|history|privateID/));
  assert.deepEqual(items.find(i=>i.root===lost&&i.source==='Claude App').parents,[root]);
  const row=items.find(i=>i.agent==='codex');
  assert.equal(row.location,'missing');
  assert.ok(row.eligible);assert.equal(row.last,1600000000000);
  await assert.rejects(store.nativeUndo({...row,root}),/配置已变化/);
  await store.nativeUndo(row);
  assert.equal(fs.readFileSync(file,'utf8'),original.replace('"trusted"','"untrusted"'));
  assert.equal(backups().length,1);
  assert.ok(!(await store.audit([])).items.some(i=>i.agent==='codex'));
});
test('native removal targets only exact allow rules, retains manual restrictions and backs up removed rules',async t=>{
  const {store,put,root,home,backups}=fixture(t);
  const allow='Read(/'+claudePath(root)+'/**)',deny=['Bash(secret)'];
  const file=put('.claude/settings.json',{permissions:{allow:[allow,'Bash(private)'],deny}});
  const [item]=(await store.audit([])).items;
  assert.ok(item.eligible);
  await store.nativeUndo(item);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).permissions,{allow:['Bash(private)'],deny});
  const backup=JSON.parse(fs.readFileSync(path.join(home,'.agentpass',backups()[0])));
  assert.deepEqual(backup.allow,[allow]);
  assert.ok(!JSON.stringify(backup).match(/secret|private\)/));
  await assert.rejects(store.nativeUndo(item),/预览已变化/);
});
test('native cancellation, concurrent change, unmanaged and managed CLI rules stay separate',async t=>{
  let response=()=>false;
  const {store,root,put,backups}=fixture(t,async()=>response());
  const file=put('.gemini/antigravity-cli/settings.json',{permissions:{allow:['read_file('+root+')']}});
  const [row]=(await store.audit([])).items;
  assert.ok((await store.nativeUndo(row)).cancelled);
  response=()=>{fs.appendFileSync(file,' ');return true;};
  await assert.rejects(store.nativeUndo(row),/配置已变化/);
  assert.equal(backups().length,0);
  response=()=>true;
  await store.nativeUndo(row);
  const spec={root,agent:'agy',level:'strict'};
  await store.apply({...spec,version:store.preview(spec).version});
  const {items}=await store.audit(store.recovery());
  assert.equal(items.length,1);assert.ok(!items[0].native);
  await assert.rejects(store.nativeUndo(row));
  await store.apply(items[0],true);
  assert.equal(backups().length,2);
});
test('ambiguous native JSON stays read-only and malformed TOML is reported',async t=>{
  const {store,root,put}=fixture(t);
  put('.gemini/antigravity-cli/settings.json','{"permissions":{},"permissions":{"allow":['+JSON.stringify('read_file('+root+')')+']}}');
  put('.codex/config.toml','[invalid');
  const {items,errors}=await store.audit([]);
  assert.ok(errors.includes('Codex TOML'));
  assert.equal(items[0].eligible,false);
  await assert.rejects(store.nativeUndo(items[0]));
});
