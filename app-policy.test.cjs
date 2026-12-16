'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {appPolicy}=require('./app-policy.cjs');
function fixture(t){
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'app-test-')));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,'项目 A'),dir=path.join(home,'.gemini/config/projects');
  fs.mkdirSync(root);fs.mkdirSync(dir,{recursive:true});
  const global=path.join(dir,'../config.json'),id=randomUUID(),file=path.join(dir,id+'.json');
  const project={id,isWorkspaceOnly:false,settings:{other:'keep'},projectResources:{resources:[
    {gitFolder:{folderUri:pathToFileURL(root).href}}]},permissionGrants:{v2Migrated:true,permissionGrants:{allow:['command(git status)']}}};
  fs.writeFileSync(global,JSON.stringify({userSettings:{globalPermissionGrants:{allow:['command(git worktree)','command(private)']}}}));
  fs.writeFileSync(file,JSON.stringify(project));
  return {home,root,global,file,project};
}
test('project grants deduplicate, persist and undo only managed additions',async t=>{
  const {home,root,file,global}=fixture(t);
  const original=fs.readFileSync(global,'utf8');
  const store=appPolicy(home,async msg=>msg.includes(root));
  const v=store.preview({root});
  assert.ok(!JSON.stringify(v).includes('command(private)'));
  assert.equal(v.items.find(x=>x.cmd==='git worktree remove').shared,'command(git worktree)');
  for(const cmd of ['git status','git worktree remove','rmdir','git','git push; echo']){
    await assert.rejects(store.apply({...v,selected:[cmd]}),/可新增/);
  }
  const added=await store.apply({...v,selected:['git branch -d','npm test']});
  assert.equal(added.items.filter(x=>x.managed).length,2);
  const more=await store.apply({...added,selected:['git push']});
  assert.equal(more.items.filter(x=>x.managed).length,3);
  await appPolicy(home,async()=>true).undo(more);
  const result=JSON.parse(fs.readFileSync(file));
  assert.deepEqual(result.permissionGrants.permissionGrants.allow,['command(git status)']);
  assert.equal(result.settings.other,'keep');
  assert.equal(fs.readFileSync(global,'utf8'),original);
});
test('cancel and concurrent updates never overwrite project',async t=>{
  const {home,root,global,file}=fixture(t);
  const original=fs.readFileSync(file,'utf8');
  const store=appPolicy(home,async()=>false);
  const data={...store.preview({root}),selected:['git push']};
  await assert.rejects(store.apply(data),/取消/);
  for(const target of [global,file]){
    const changing=appPolicy(home,async()=>{fs.appendFileSync(target,' ');return true;});
    await assert.rejects(changing.apply({...data,version:changing.preview({root}).version}),/变化/);
  }
  assert.equal(fs.readFileSync(file,'utf8'),original+' ');
});
test('refuses conflicting, legacy, ambiguous and multi-folder permissions',async t=>{
  const {home,root,file,project}=fixture(t);
  const store=appPolicy(home,async()=>true);
  const preview=()=>store.preview({root});
  const save=()=>fs.writeFileSync(file,JSON.stringify(project));
  project.permissionGrants.permissionGrants.ask=['command(git)'];save();
  await assert.rejects(store.apply({...preview(),selected:['git push']}),/可新增/);
  project.permissionGrants.v2Migrated=false;save();assert.throws(preview,/格式/);
  project.permissionGrants.v2Migrated=true;
  project.projectResources.resources.push({folderUri:pathToFileURL(home).href});save();
  assert.throws(preview,/单目录/);
  project.projectResources.resources.pop();save();
  const id=randomUUID();
  fs.writeFileSync(path.join(path.dirname(file),id+'.json'),JSON.stringify({...project,id}));
  assert.throws(preview,/多个/);
});
test('only migrated empty projects can initialize rules and replaced files lose ownership',async t=>{
  const {home,root,file,project}=fixture(t);
  delete project.permissionGrants.permissionGrants;
  fs.writeFileSync(file,JSON.stringify(project));
  const store=appPolicy(home,async()=>true);
  const v=await store.apply({...store.preview({root}),selected:['git commit']});
  assert.ok(v.items.some(x=>x.managed));
  fs.copyFileSync(file,file+'.new');fs.renameSync(file+'.new',file);
  assert.ok(!store.preview({root}).items.some(x=>x.managed));
  await assert.rejects(store.undo(v),/变化/);
});

test('模式单独调整、合并命令和撤销均保留原有设置',async t=>{
  const {home,root,file,project,global}=fixture(t);
  const original=fs.readFileSync(global,'utf8');
  const store=appPolicy(home,async()=>true);
  const start=store.preview({root});
  assert.equal(start.preset,'inherit');
  const auto=await store.apply({...start,newPreset:'auto'});
  assert.equal(auto.presetManaged,true);
  const next=JSON.parse(fs.readFileSync(file));
  assert.equal(next.settings.permissionPreset,'AGENT_PERMISSION_PRESET_AUTO');
  assert.deepEqual(next.permissionGrants,project.permissionGrants);
  const combined=await store.apply({...auto,newPreset:'review',selected:['git push']});
  assert.equal(combined.preset,'review');
  assert.ok(combined.items.some(x=>x.managed));
  await store.undo(combined);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),project);
  assert.equal(fs.readFileSync(global,'utf8'),original);
});
test('Turbo 或继承全局 Turbo 均须明确确认，未知模式不写入',async t=>{
  const {home,root,file,project,global}=fixture(t);
  project.settings.permissionPreset='AGENT_PERMISSION_PRESET_DEFAULT';
  fs.writeFileSync(file,JSON.stringify(project));
  const config=JSON.parse(fs.readFileSync(global));
  config.userSettings.permissionPreset='AGENT_PERMISSION_PRESET_TURBO';
  fs.writeFileSync(global,JSON.stringify(config));
  const store=appPolicy(home,async message=>message.includes('关闭终端沙箱'));
  const v=store.preview({root});
  for(const newPreset of ['inherit','turbo'])await assert.rejects(store.apply({...v,newPreset}),/Turbo/);
  await assert.rejects(store.apply({...v,newPreset:'arbitrary'}),/模式/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),project);
  const changed=await store.apply({...v,newPreset:'inherit',acceptTurbo:true});
  assert.equal(changed.preset,'inherit');
  await appPolicy(home,async()=>true).undo(changed);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),project);
});
test('recovery includes an offline App receipt and drops it after undo',async t=>{
  const {home,root}=fixture(t);
  const app=appPolicy(home,async()=>true);
  assert.deepEqual(app.recovery(),[]);
  await app.apply({...app.preview({root}),selected:['git push']});
  const [row]=app.recovery();
  assert.equal(row.root,root);
  assert.ok(row.app&&row.eligible);
  assert.equal(row.expected,1);
  assert.ok(!JSON.stringify(row).includes('command(private)'));
  await app.undo(row);
  assert.deepEqual(app.recovery(),[]);
});
