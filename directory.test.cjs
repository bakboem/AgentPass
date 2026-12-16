'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'),test=require('node:test');
const {directoryStore}=require('./directory.cjs');
function fixture(t,confirm=async()=>true){
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'directory-test-')));
 t.after(()=>fs.rmSync(home,{force:true,recursive:true}));
 const root=path.join(home,'app space');
 fs.mkdirSync(path.join(root,'src'),{recursive:true});
 const agy=path.join(home,'.gemini/antigravity-cli/settings.json');
 fs.mkdirSync(path.dirname(agy),{recursive:true});
 fs.writeFileSync(agy,'{"permissions":{"allow":["command(ls)"]}}');
 const store=directoryStore(home,confirm);
 const request=(agent,level,allowScripts=false)=>{
   const data={agent,level,allowScripts,root};
   return {...data,version:store.preview(data).version};
 };
 return {home,root,store,request,agy};
}
test('三家配置逐档写入、去重、降档与撤销',async t=>{
 for(const agent of ['claude','agy','codex']){
  const {store,request,root,agy}=fixture(t);
  for(const level of ['normal','broad','strict']){
   const data=request(agent,level);
   const plan=store.preview(data);
   assert.ok(plan.changed);
   assert.equal(plan.writes.includes(root),level==='broad');
   if(level==='strict')assert.equal(plan.writes.length,0);
   await store.apply(data);
   assert.equal(store.preview(data).changed,false);
   assert.equal(store.list().length,1);
   if(agent==='agy')assert.deepEqual(JSON.parse(fs.readFileSync(agy)).permissions.allow.filter(x=>x.startsWith('command')),['command(ls)']);
  }
  const file=store.preview(request(agent,'strict')).file;
  await store.apply({id:store.list()[0].id},true);
  assert.equal(store.list().length,0);
  if(agent==='agy')assert.deepEqual(JSON.parse(fs.readFileSync(file)).permissions.allow,['command(ls)']);
  else assert.equal(fs.existsSync(file),false);
 }
});
test('拒绝、路径穿越、链接、伪造脚本和过期预览不改原项目',async t=>{
 const {home,store,request,root}=fixture(t,async()=>false);
 const data=request('claude','normal');
 for(const dir of [home,'/','/tmp',home+'/foo(*)'])assert.throws(()=>store.preview({...data,root:dir}));
 assert.throws(()=>request('claude','normal',true));
 assert.ok(store.preview(request('claude','broad',true)).rules.includes('Bash(npm test)'));
 assert.ok(!store.preview(request('claude','broad')).rules.includes('Bash(npm test)'));
 assert.equal((await store.apply(data)).cancelled,true);
 assert.ok(!fs.existsSync(path.join(root,'.claude')));
 await assert.rejects(store.apply({...data,level:'broad'}));
 fs.symlinkSync(home,path.join(root,'.claude'));
 assert.throws(()=>store.preview(data));
});
test('Claude 保留原有规则，配置变化时不提交',async t=>{
 const {root,store,request}=fixture(t);
 const file=path.join(root,'.claude/settings.local.json');
 fs.mkdirSync(path.dirname(file));
 fs.writeFileSync(file,JSON.stringify({permissions:{allow:['Bash(ls)']},keep:'yes'}));
 const data=request('claude','normal');
 assert.ok(store.preview(data).skipped.includes('Bash(ls)'));
 fs.appendFileSync(file,' ');
 await assert.rejects(store.apply(data));
 await store.apply(request('claude','normal'));
 await store.apply({id:store.list()[0].id},true);
 assert.deepEqual(JSON.parse(fs.readFileSync(file)),{permissions:{allow:['Bash(ls)']},keep:'yes'});
});
test('本机 Codex 沙箱验证项目写入边界',{skip:process.env.HANDOFF_TEST_CODEX!=='1'||process.platform!=='darwin'},async t=>{
 const {home,root,store,request}=fixture(t);
 const config=path.join(home,'sandbox');fs.mkdirSync(config);
 for(const level of ['strict','normal','broad']){
   const data=request('codex',level);
   await store.apply(data);
   fs.copyFileSync(store.preview(data).file,path.join(config,'config.toml'));
   const result=spawnSync('codex',['sandbox','-P','handoff_local','-C',root,'/bin/sh','-c',
     'for f in ./src/probe ./probe ../probe; do if /usr/bin/touch "$f" 2>/dev/null; then echo yes; else echo no; fi; done'],
     {cwd:root,env:{...process.env,CODEX_HOME:config},encoding:'utf8',timeout:10000});
   assert.equal(result.status,0,result.stderr);
   assert.deepEqual(result.stdout.trim().split('\n'),[level==='strict'?'no':'yes',level==='broad'?'yes':'no','no'],result.stderr);
 }
});
test('Unity 推荐限定到 Assets，不添加项目设置、缓存或脚本权限',async t=>{
 const {root,store,request}=fixture(t);
 for(const folder of ['Assets','ProjectSettings','Library','Packages','.git'])fs.mkdirSync(path.join(root,folder));
 const data=request('claude','smart');
 const preview=store.preview(data);
 assert.deepEqual(preview.project.types,['Unity']);
 assert.deepEqual(preview.writes,[root+'/Assets']);
 assert.ok(preview.rules.includes('Bash(git status)'));
 assert.ok(!preview.rules.some(x=>x.includes('npm')));
 fs.mkdirSync(path.join(root,'tests'));
 await assert.rejects(store.apply(data),/预览已变化/);
});
test('静态识别不执行 package 脚本，不读取链接，不输出密钥',async t=>{
 const {root,home,store,request}=fixture(t);
 fs.writeFileSync(root+'/package.json',JSON.stringify({scripts:{build:'touch DO_NOT_RUN',postinstall:'secret-command'}}));
 fs.writeFileSync(root+'/.env','fake-secret');
 fs.symlinkSync(home,root+'/lib');
 fs.mkdirSync(root+'/tests');
 const view=store.preview(request('claude','smart'));
 assert.deepEqual(view.project.types,['Node.js']);
 assert.deepEqual(view.project.folders,['src','tests']);
 assert.ok(view.project.review.some(x=>x.includes('build')));
 assert.ok(view.project.warnings.some(x=>x.includes('敏感')));
 assert.ok(!/secret|DO_NOT_RUN|Bash\(npm/.test(JSON.stringify(view)));
 assert.ok(!view.rules.includes('Bash(git status)'));
 assert.equal(fs.existsSync(root+'/DO_NOT_RUN'),false);
});
test('未知类型只读，显式规则跨层去重，权限对比随写入与撤销更新',async t=>{
 const {root,home,store,request}=fixture(t);
 assert.equal(store.preview(request('agy','smart')).writes.length,0);
 fs.writeFileSync(root+'/pyproject.toml','');
 fs.mkdirSync(home+'/.claude');fs.writeFileSync(home+'/.claude/settings.json',JSON.stringify({permissions:{allow:['Bash(ls)']}}));
 fs.mkdirSync(root+'/.claude');fs.writeFileSync(root+'/.claude/settings.json',JSON.stringify({permissions:{allow:['Read(/'+root+'/**)']}}));
 const data=request('claude','smart');
 const v=store.preview(data);
 assert.equal(v.existing.length,2);
 assert.deepEqual(store.compare(root)[0].access,['已有','建议新增']);
 await store.apply(data);
 assert.deepEqual(store.compare(root)[0].access,['已有','已有']);
 assert.equal(store.preview(request('claude','smart')).changed,false);
 assert.equal(store.list()[0].state,'配置已核对');
 await store.apply({id:store.list()[0].id},true);
 assert.deepEqual(store.compare(root)[0].access,['已有','建议新增']);
});
test('保留询问与拒绝规则，目标配置缺失时显示异常',async t=>{
 const {root,home,store,request}=fixture(t);
 fs.mkdirSync(home+'/.claude');
 fs.writeFileSync(home+'/.claude/settings.json',JSON.stringify({permissions:{deny:['Read(./.env)']}}));
 const data=request('claude','smart');
 assert.ok(store.preview(data).blocked.length);
 await assert.rejects(store.apply(data),/核对/);
 const agy=request('agy','smart');
 await store.apply(agy);
 fs.unlinkSync(store.preview(agy).file);
 assert.equal(store.list()[0].state,'配置缺失');
});
test('Antigravity CLI 只核对工作台写入的目录规则，能逐条标出缺失',async t=>{
 const {store,request,agy}=fixture(t);
 await store.apply(request('agy','normal'));
 const before=store.list()[0];
 assert.equal(before.rules.length,before.expected);
 assert.ok(before.rules.every(x=>x.matched&&/^(read|write)_file\(/.test(x.rule)));
 const conf=JSON.parse(fs.readFileSync(agy));
 conf.permissions.allow=conf.permissions.allow.filter(rule=>rule!==before.rules[0].rule);
 fs.writeFileSync(agy,JSON.stringify(conf));
 const after=store.list()[0];
 assert.equal(after.rules[0].matched,false);
 assert.equal(after.found,before.found-1);
 assert.equal(after.state,'规则有缺失');
});

test('按厂商只写入所选权限，保留 Codex 基础限制',async t=>{
 const {store,root}=fixture(t);
 for(const agent of ['claude','agy','codex']){
   const spec={agent,root,level:'normal'};
   const initial=store.preview(spec);
   const omit=initial.choices.find(x=>x.includes(root+'/src'));
   assert.ok(omit);
   spec.excluded=[omit];
   const preview=store.preview(spec);
   assert.ok(!preview.writes.includes(root+'/src'));
   assert.ok(!preview.rules.includes(omit));
   assert.throws(()=>store.preview({...spec,excluded:['unknown']}),/可选规则/);
   await store.apply({...spec,version:preview.version});
   const text=fs.readFileSync(preview.file,'utf8');
   assert.ok(!text.includes(root+'/src'));
   if(agent==='codex')assert.match(text,/enabled = false/);
   assert.deepEqual(store.list().find(e=>e.agent===agent).excluded,[omit]);
   assert.equal(store.preview(spec).changed,false);
 }
});

test('Claude 可手动选择 Git 权限，严谨档禁止写入与远端操作，撤销保留原有规则',async t=>{
 const {root,store,home}=fixture(t);
 const data={agent:'claude',level:'smart',root};
 const git=['git status','git add -u','git commit -m *','git push'];
 const before=store.preview(data);
 assert.ok(!before.rules.some(r=>r.startsWith('Bash(git ')));
 assert.ok(before.gitOptions[0].commands.includes('git status'));
 for(const cmd of ['git push','git add -u','git commit -m *'])
   assert.throws(()=>store.preview({...data,level:'strict',git:[cmd]}),/Git/);
 for(const cmd of ['git *','git push --force','git status; echo hi'])
   assert.throws(()=>store.preview({...data,git:[cmd]}),/Git/);
 assert.throws(()=>store.preview({...data,agent:'agy',git}),/Git/);
 fs.mkdirSync(home+'/.claude');
 fs.writeFileSync(home+'/.claude/settings.json',JSON.stringify({permissions:{allow:['Bash(git status:*)']}}));
 const plan=store.preview({...data,git});
 assert.ok(plan.skipped.includes('Bash(git status)'));
 await store.apply({...data,git,version:plan.version});
 const saved=store.list()[0];
 assert.deepEqual(saved.git,git);
 const allow=JSON.parse(fs.readFileSync(plan.file)).permissions.allow;
 assert.ok(!allow.includes('Bash(git status)'));
 assert.ok(git.slice(1).every(c=>allow.includes('Bash('+c+')')));
 assert.ok(!allow.includes('Bash(git fetch)'));
 assert.equal(store.preview({...data,git}).changed,false);
 await store.apply({id:saved.id},true);
 assert.ok(!fs.existsSync(plan.file));
});

test('Claude 逐项模式、修改、重复预览与撤销只处理本人确认过的规则',async t=>{
 const prompts=[];
 const {root,store}=fixture(t,async message=>{prompts.push(message);return true});
 const file=path.join(root,'.claude/settings.local.json');
 const initial={permissions:{allow:['Bash(ls)','Bash(echo)'],ask:[]},other:true};
 fs.mkdirSync(path.dirname(file));fs.writeFileSync(file,JSON.stringify(initial));
 const spec={agent:'claude',root,level:'normal',git:['git push'],modes:{
   'Bash(ls)':'deny','Bash(git push)':'ask'
 }};
 const edit='Edit(/'+root+'/src/**)';
 spec.modes[edit]='ask';
 const view=store.preview(spec);
 assert.ok(!view.writes.includes(root+'/src'));
 await store.apply({...spec,version:view.version});
 const read=()=>JSON.parse(fs.readFileSync(file));
 assert.deepEqual(read().permissions.deny,['Bash(ls)']);
 assert.deepEqual(read().permissions.ask,[edit,'Bash(git push)']);
 assert.ok(prompts[0].includes('禁止 · Bash(ls)'));
 assert.ok(prompts[0].includes('每次询问 · Bash(git push)'));
 assert.equal(store.list()[0].state,'配置已核对');
 assert.equal(store.list()[0].counts.ask,2);
 assert.equal(store.preview(spec).changed,false);
 const changed={...spec,modes:{'Bash(ls)':'ask','Bash(git push)':'deny'}};
 const next=store.preview(changed);
 assert.ok(next.remove.includes('Bash(ls)')&&next.added.includes('Bash(ls)'));
 await assert.rejects(store.apply({...changed,version:view.version}),/预览/);
 await store.apply({...changed,version:next.version});
 assert.deepEqual(read().permissions.ask,['Bash(ls)']);
 assert.deepEqual(read().permissions.deny,['Bash(git push)']);
 assert.ok(prompts[1].includes('移除 禁止 · Bash(ls)'));
 await store.apply({id:store.list()[0].id},true);
 assert.deepEqual(read(),initial);
});
test('Claude 模式只作用于本次选择，拒绝未知模式、未选择规则和跨厂商提交',async t=>{
 const {root,store}=fixture(t);
 const data={agent:'claude',root,level:'strict'};
 for(const modes of [{'Bash(ls)':'silent'},{'Bash(git push)':'deny'},[],null,{'Bash(ls)':['deny']},{'Bash(ls)':true}])
   assert.throws(()=>store.preview({...data,modes}),/模式/);
 const modes={'Bash(ls)':'deny'};
 assert.throws(()=>store.preview({...data,modes,excluded:['Bash(ls)']}),/模式/);
 assert.throws(()=>store.preview({...data,modes,agent:'codex'}),/模式/);
 const spec={...data,modes,excluded:store.preview(data).choices.filter(x=>x!=='Bash(ls)')};
 const view=store.preview(spec);
 await store.apply({...spec,version:view.version});
 assert.deepEqual(JSON.parse(fs.readFileSync(view.file)),{permissions:{deny:['Bash(ls)']}});
 const id=store.list()[0].id;
 fs.writeFileSync(view.file,JSON.stringify({permissions:{allow:['Bash(ls)']}}));
 assert.equal(store.list()[0].found,0);
 await assert.rejects(store.apply({id},true),/手动修改/);
 fs.writeFileSync(view.file,JSON.stringify({permissions:{deny:['Bash(ls)']}}));
 await store.apply({id},true);
 assert.ok(!fs.existsSync(view.file));
});

test('Codex 三种前缀权限独立调整、清空与撤销，保留原项目文件',async t=>{
 const {store,root}=fixture(t);
 const dir=path.join(root,'.codex'),config=path.join(dir,'config.toml');
 fs.mkdirSync(path.join(dir,'rules'),{recursive:true});
 const other=path.join(dir,'rules','custom.rules');
 fs.writeFileSync(other,'# user\n');
 fs.writeFileSync(config,'model = "test"\n');
 const spec={root,agent:'codex',level:'normal',modes:{pwd:'allow',ls:'ask','git push':'deny'}};
 const apply=()=>store.apply({...spec,version:store.preview(spec).version});
 const {ruleFile}=store.preview(spec);
 const saved=await apply();
 assert.match(saved.reloadHint,/建议在当前项目中新建 Codex 线程/);
 const rules=fs.readFileSync(ruleFile,'utf8');
 assert.match(rules,/\["pwd"\], decision="allow"/);
 assert.match(rules,/\["ls"\], decision="prompt"/);
 assert.match(rules,/\["git","push"\], decision="forbidden"/);
 const entry=store.list()[0];
 assert.equal(entry.found,entry.expected);
 assert.deepEqual(entry.counts,{allow:1,ask:1,deny:1});
 assert.equal(store.preview(spec).changed,false);
 spec.modes.ls='deny';
 assert.deepEqual(store.preview(spec).remove,['ls']);
 assert.deepEqual(store.preview(spec).added,['ls']);
 await apply();
 spec.modes={};
 await apply();
 assert.equal(fs.existsSync(ruleFile),false);
 spec.modes={ls:'ask'};
 await apply();
 const undone=await store.apply({id:entry.id},true);
 assert.equal(undone.reloadHint,saved.reloadHint);
 assert.equal(fs.existsSync(ruleFile),false);
 assert.equal(fs.readFileSync(config,'utf8'),'model = "test"\n');
 assert.equal(fs.readFileSync(other,'utf8'),'# user\n');
});
test('Codex 拒绝未知前缀、无效模式、冲突文件及链接目录',async t=>{
 const {store,root,home}=fixture(t);
 const spec={root,agent:'codex',level:'strict',modes:{ls:'ask'}};
 for(const modes of [{'git *':'allow'},{ls:'bad'},{'git push':'allow'}])
   assert.throws(()=>store.preview({...spec,modes}),/命令前缀/);
 const {ruleFile,version}=store.preview(spec),dir=path.dirname(ruleFile);
 fs.mkdirSync(path.dirname(dir));
 fs.symlinkSync(home,dir);
 assert.throws(()=>store.preview(spec),/真实目录/);
 fs.unlinkSync(dir);fs.mkdirSync(dir);
 fs.writeFileSync(ruleFile,'# custom');
 await assert.rejects(store.apply({...spec,version}),/未覆盖/);
 fs.unlinkSync(ruleFile);
 await store.apply({...spec,version});
 fs.writeFileSync(ruleFile,'# edited');
 const entry=store.list()[0];
 assert.equal(entry.state,'命令规则已变化');
 await assert.rejects(store.apply({id:entry.id},true),/未覆盖/);
 assert.equal(fs.readFileSync(ruleFile,'utf8'),'# edited');
});
test('Codex 规则写入失败时回滚沙箱配置',async t=>{
 const {store,root}=fixture(t);
 const spec={root,agent:'codex',level:'normal',modes:{ls:'ask'}};
 const {ruleFile,file,version}=store.preview(spec);
 const rename=fs.renameSync;
 t.mock.method(fs,'renameSync',(from,to)=>{
   if(to===ruleFile)throw Error('模拟写入失败');
   return rename(from,to);
 });
 await assert.rejects(store.apply({...spec,version}),/模拟写入失败/);
 assert.equal(fs.existsSync(file),false);
 assert.equal(store.list().length,0);
});
test('English confirmation preserves project paths and cancellation',async t=>{
 const {store,request,root}=fixture(t,async(message,language)=>{
   assert.equal(language,'en');
   assert.ok(message.includes(root));
   assert.match(message,/Settings file:/);
   assert.doesNotMatch(message,/[一-龥]/);
   return false;
 });
 for(const agent of ['claude','codex','agy']){
   assert.deepEqual(await store.apply({...request(agent,'normal'),language:'en'}),{cancelled:true});
 }
});
test('recovery checks parent coverage by provider, boundary and rule mode',async t=>{
  const {root,store,home}=fixture(t);
  const child=path.join(root,'subproject'),sibling=root+'2';
  fs.mkdirSync(child);fs.mkdirSync(sibling);
  async function grant(dir,agent,modes={}){
    const spec={root:dir,agent,level:'strict',modes};
    await store.apply({...spec,version:store.preview(spec).version});
  }
  await grant(root,'claude');
  await grant(child,'claude');
  await grant(sibling,'claude');
  await grant(child,'codex');
  const row=(dir,agent='claude')=>store.recovery().find(x=>x.agent===agent&&x.root===dir);
  assert.deepEqual(row(child).parents,[root]);
  assert.deepEqual(row(child,'codex').parents,[]);
  assert.deepEqual(row(sibling).parents,[]);
  const first=row(root);
  await grant(root,'claude',{['Read(/'+root+'/**)']:'deny'});
  assert.equal(row(root).restricted,true);
  assert.deepEqual(row(child).parents,[]);
  await assert.rejects(store.apply(first,true),/预览已变化/);
  const global=path.join(home,'.claude');
  fs.mkdirSync(global);
  fs.writeFileSync(path.join(global,'settings.json'),JSON.stringify({permissions:{allow:['Read(/'+root+'/**)','Bash(secret)']}}));
  assert.deepEqual(row(child).parents,[root]);
  assert.ok(!JSON.stringify(store.recovery()).includes('secret'));
});
test('recovery retains unrelated CLI rules and skips unavailable projects',async t=>{
  const {root,agy,store,request,home}=fixture(t);
  await store.apply(request('agy','strict'));
  const config=JSON.parse(fs.readFileSync(agy));
  config.permissions.allow.push('write_file('+home+')');
  fs.writeFileSync(agy,JSON.stringify(config));
  const [row]=store.recovery();
  assert.deepEqual(row.parents,[home]);
  await store.apply(row,true);
  assert.deepEqual(JSON.parse(fs.readFileSync(agy)).permissions.allow,['command(ls)','write_file('+home+')']);
  await store.apply(request('claude','strict'));
  fs.renameSync(root,root+'-moved');
  assert.equal(store.recovery()[0].eligible,false);
});
