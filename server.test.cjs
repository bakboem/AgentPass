'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const {createServer}=require('./server.cjs');
const {candidates,snapshot}=require('./discovery.cjs');
test('仅识别存活 Agent，保留带空格的目录，排除辅助进程与主目录',()=>{
 const rows=candidates(['1 S claude','2 Z codex','3 S /Applications/Claude Helper','4 S /bin/codex','5 S /bin/agy']
  .map(s=>s.replace(/(\d . )/,'$1Wed Dec 16 12:00:00 2026 ')).join('\n'));
 const data=snapshot(rows,'p1\0\nfcwd\0n/tmp/a b\0\np4\0\nfcwd\0n/home/test\0\np5\0\nfcwd\0n/\0','/home/test');
 assert.deepEqual(data.map(r=>r.agent),['agy','claude','codex']);
 assert.deepEqual(data.map(r=>r.root),[null,'/tmp/a b',null]);
 assert.deepEqual(snapshot([],''),[]);
});
async function setup(t){
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'live-')));
 const rows=[{id:'a',root:dir},{id:'b',root:null}];
 const directories=require('./directory.cjs').directoryStore(dir,async()=>true);
 const server=createServer(async()=>rows,Date.now,directories);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 async function api(route,body={},status=200){
   const res=await fetch(base+'/'+route,{method:'POST',body:JSON.stringify(body),headers:{origin:base,'content-type':'application/json'}});
   assert.equal(res.status,status);return res.json();
 }
 return {dir,rows,api,base};
}
test('转授、共享及旧派发接口均已移除，状态只提供目录权限',async t=>{
 const {api}=await setup(t);
 for(const route of ['start','prepare','cancel','preview','grant','revoke','pull','native','undo','check','batch-preview'])await api(route,{},404);
 const state=await api('state');
 for(const key of ['grants','rules','saved','unassigned'])assert.ok(!(key in state));
 for(const scope of ['global','unassigned'])assert.equal((await api('state',{scope})).scope,'');
 assert.ok(state.rows.every(r=>!('rights' in r)));
});
test('本地规则按来源展示，不返回命令参数和密钥，不赋予工具调用权',async t=>{
  const {dir}=await setup(t);
  const {inventory}=require('./permissions.cjs');
  const folder=path.join(dir,'.claude');fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder,'settings.json'),JSON.stringify({env:{token:'private-value'},permissions:{allow:['Bash(echo private-value)'],deny:['Read(private-value)']}}));
  const row={id:'test',agent:'claude',root:dir};
  const config=(await inventory([row])).test;
  assert.ok(config.some(x=>x.origin.startsWith('项目')&&x.status==='拒绝'));
  assert.ok(!JSON.stringify(config).includes('private-value'));
});
test('只接受当前扫描到的进程标识，状态不暴露启动时间',async t=>{
 const {rows,api}=await setup(t);
 rows[0].starts=['Wed Dec 16 12:00:00 2026'];
 const state=await api('state');
 assert.equal(state.rows[0].runtime.verified,false);
 assert.ok(!('starts' in state.rows[0]));
 await api('launch-mode',{id:'unknown',pid:process.pid},400);
 rows.shift();
 await api('launch-mode',{id:'a'},400);
});
test('只查看所选的在线项目配置，进程退出后停止读取，目录消失后清空选择',async t=>{
 const {dir,api,rows}=await setup(t);
 const a=dir+'/a',b=dir+'/b';
 for(const root of [a,b]){
   fs.mkdirSync(root+'/.claude',{recursive:true});
   fs.writeFileSync(root+'/.claude/settings.json',JSON.stringify({permissions:{allow:[root===a?'Bash(ls)':'Bash(pwd)']}}));
 }
 fs.mkdirSync(a+'/.codex');
 fs.writeFileSync(a+'/.codex/config.toml','default_permissions="demo"\n[permissions.demo.filesystem]\n"'+a+'"="read"\n');
 rows[0]={id:'a',agent:'claude',kind:'CLI',root:a};
 rows[1]={id:'b',agent:'claude',kind:'CLI',root:b};
 const one=await api('state',{scope:a});
 assert.equal(one.scope,a);
 assert.deepEqual(one.projectConfig.claude.map(x=>x.label),['Bash · ls']);
 assert.equal(one.projectConfig.codex.at(-1).status,'读取');
 assert.equal((await api('state',{scope:b})).projectConfig.claude[0].label,'Bash · pwd');
 assert.deepEqual((await api('state',{scope:dir})).projectConfig,{});
 rows.shift();
 assert.deepEqual((await api('state',{scope:a})).projectConfig,{});
 fs.rmSync(a,{recursive:true});
 assert.equal((await api('state',{scope:a})).scope,'');
});

test('目录工作台不自动选择项目，可预览尚无在线进程的目录',async t=>{
 const {api,rows,dir}=await setup(t);
 const root=path.join(dir,'empty');
 fs.mkdirSync(root);
 rows.splice(0,rows.length,{id:'live',agent:'agy',kind:'CLI',root:dir});
 const initial=await api('state');
 assert.equal(initial.scope,'');
 assert.equal(initial.rows.length,1);
 assert.deepEqual(initial.projectConfig,{});
 const other=await api('state',{scope:root});
 assert.equal(other.scope,root);
 assert.equal(other.scopes.find(s=>s.root===root).active,0);
 fs.rmdirSync(root);
 assert.equal((await api('state',{scope:root})).scope,'');
});

test('Codex 后台守护进程及其子进程不计入 CLI，保留独立 CLI 和桌面端',()=>{
 const daemon='/Users/test/.codex/packages/app-server-daemon/releases/0.178.0-aarch64-apple-darwin/bin/codex';
 const commands=[daemon,daemon,'/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex','/opt/homebrew/bin/codex'];
 const ps=commands.map((cmd,i)=>(i+1)+' S Wed Dec 16 12:00:00 2026 '+cmd).join('\n');
 assert.deepEqual(candidates(ps).map(r=>[r.pid,r.kind]),[[3,'桌面端'],[4,'CLI']]);
});

test('按目录隔离授权记录和 CLI 检查目标，保留离线目录的调整和撤销',async t=>{
 const {dir,rows,api}=await setup(t);
 rows.length=0;
 for(const name of ['a','b']){
   const root=path.join(dir,name);
   fs.mkdirSync(root);
   const data={root,agent:'claude',level:'strict'};
   const {version}=await api('directory-preview',data);
   await api('directory-apply',{...data,version});
 }
 const initial=await api('state');
 assert.deepEqual(initial.directories,[]);
 assert.deepEqual(initial.cli.targets,[]);
 assert.equal(initial.scopes.length,2);
 const scope=path.join(dir,'a');
 const state=await api('state',{scope});
 assert.deepEqual(state.directories.map(e=>e.root),[scope]);
 assert.ok(state.cli.targets.every(t=>t.root===scope));
 await api('directory-undo',{id:state.directories[0].id});
 assert.deepEqual((await api('state',{scope})).directories,[]);
 assert.equal((await api('state',{scope:path.join(dir,'b')})).directories.length,1);
});
test('console serves local branding and language resources before app initialization',async t=>{
  const {base}=await setup(t);
  const html=await (await fetch(base)).text();
  for(const id of ['language','recoveryLanguage']){
    const menu=html.match(new RegExp('<select id="'+id+'"[^>]*>(.*?)</select>'))?.[1];
    assert.match(menu,/value="en"[^>]*>English<.*value="zh-CN"[^>]*>中文</);
  }
  assert.match(html,/src="i18n.js"[\s\S]*src="app.js"/);
  for(const resource of ['assets/agentpass-shield.svg','messages.js','i18n.js','icons/agy.png','icons/claude.png','icons/codex.png']){
    const response=await fetch(base+'/'+resource);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),resource.endsWith('.js')?/javascript/:/^image\//);
    assert.ok((await response.arrayBuffer()).byteLength>0);
  }
});
