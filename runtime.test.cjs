'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {sessionInfo,launchMode,threadScope}=require('./runtime.cjs');
test('只返回进程启动时间及 PID 均匹配的会话摘要',t=>{
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'runtime-')));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const dir=path.join(home,'.claude','sessions');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'33.json');
  const row={agent:'claude',pids:[33],starts:['Wed Dec 16 12:00:00 2026']};
  const data={pid:33,procStart:row.starts[0],sessionId:'12345678-1234-1234-1234-abcdef012345',status:'idle',private:'hidden'};
  const write=d=>fs.writeFileSync(file,JSON.stringify({...data,...d}));
  write({});
  assert.deepEqual(sessionInfo(row,home),{verified:false,sessions:[{pid:33,ref:'12345678',status:'idle'}]});
  for(const change of [{pid:34},{procStart:'older'},{sessionId:'invalid'}]){
    write(change);assert.deepEqual(sessionInfo(row,home).sessions,[]);
  }
  write({});fs.renameSync(file,file+'.old');fs.symlinkSync(file+'.old',file);
  assert.deepEqual(sessionInfo(row,home).sessions,[]);
  fs.unlinkSync(file);
  assert.deepEqual(sessionInfo(row,home).sessions,[]);
});
test('启动模式只允许明确的单项枚举',()=>{
  assert.equal(launchMode('claude','claude --permission-mode=default'),'default');
  assert.equal(launchMode('codex','codex --sandbox read-only'),'read-only');
  for(const args of ['--permission-mode secret','-p --permission-mode auto','--permission-mode auto --permission-mode plan','-- --permission-mode plan'])
    assert.equal(launchMode('claude','claude '+args),null);
});
test('配置完整、进程或会话在线均不能证明线程已授权',()=>{
  const entry={agent:'agy',root:'/work',state:'配置已核对'};
  assert.match(threadScope(entry,[]).reason,/未检测/);
  assert.match(threadScope(entry,[{agent:'agy',kind:'桌面端'}]).reason,/桌面端/);
  assert.match(threadScope(entry,[{agent:'agy',kind:'CLI',root:'/workspace'}]).reason,/没有/);
  const match=threadScope({...entry,agent:'claude'},[{agent:'claude',root:'/work/a',runtime:{sessions:[{},{}]}}]);
  assert.equal(match.verified,false);assert.match(match.reason,/2 个候选/);
});
test('桌面端与 CLI 同时在线时，单独说明 CLI 状态，不混用进程或目录',()=>{
 const {cardScope}=require('./runtime.cjs');
 const desktop={agent:'agy',kind:'桌面端',root:'/project'};
 const cli={agent:'agy',kind:'CLI',root:'/another'};
 const all=[desktop,cli];
 assert.equal(cardScope(desktop,[desktop]).state,'noCli');
 assert.equal(cardScope(desktop,all).state,'separate');
 assert.equal(cardScope(cli,all).state,'cli');
 assert.equal(threadScope(desktop,all).state,'noMatch');
 assert.equal(threadScope(cli,all).state,'cli');
 assert.equal(threadScope(cli,[]).state,'noCli');
 assert.equal(threadScope({agent:'claude'},[]).state,'offline');
 assert.equal(cardScope({agent:'codex',kind:'桌面端'},all).state,'desktop');
 assert.equal(cardScope({agent:'claude',kind:'CLI',runtime:{sessions:[{}]}},all).state,'session');
});

test('会话锁只关联同时存活的进程及直属语言服务，排除旧锁、重复句柄与 PID 复用',()=>{
 const {owners,correlate}=require('./live-sessions.cjs');
 const start='Wed Dec 16 12:00:00 2026';
 const rows=['codex','agy','agy'].map((agent,i)=>({agent,id:String(i),pids:[i+1],starts:[start],kind:i===2?'CLI':'桌面端'}));
 const helper='/Applications/Antigravity.app/Contents/Resources/bin/language_server';
 const ps=['codex','Antigravity','agy',helper,helper].map((cmd,i)=>
   (i+1)+' '+(i===3?2:0)+' S '+start+' '+cmd).join('\n');
 const before=owners(rows,ps);
 const lock='abcd0001-1234-1234-1234-abcdef012345.lock';
 const fd=(pid,dir)=>'p'+pid+'\0\nf7\0n/home/'+dir+'/'+lock+'\0\n';
 const codex=fd(1,'.codex/thread-writer-locks'),app=fd(4,'.gemini/antigravity/presence');
 const output=codex+codex+app+fd(5,'.gemini/antigravity/presence')+fd(3,'.gemini/antigravity-cli/presence')+
   fd(2,'.codex/thread-writer-locks')+codex.replace('abcd0001','bad')+codex.replace('f7','fcwd');
 const sessions=correlate(before,before,output,'/home');
 assert.deepEqual(sessions.get('0'),[{pid:1,ref:'abcd0001',source:'writer'}]);
 assert.deepEqual(sessions.get('1'),[{pid:4,ref:'abcd0001',source:'presence'}]);
 assert.equal(sessions.get('2').length,1);
 assert.equal(correlate(before,owners(rows,ps.replaceAll('12:00','13:00')),output,'/home').size,0);
 assert.equal(correlate(before,owners(rows,ps.replace('4 2 S','4 1 S')),app,'/home').size,0);
});

test('按在线会话 ID 只读查询目录，支持多个工作区，忽略历史和不可用路径',async t=>{
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'sessions-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const {sessionDirectories}=require('./live-sessions.cjs');
 const {execFileSync}=require('node:child_process');
 const {pathToFileURL}=require('node:url');
 const id='abcd0001-1234-1234-1234-abcdef012345';
 const a=path.join(home,'app space'),b=path.join(home,'项目'),old=path.join(home,'old');
 for(const root of [a,b,old])fs.mkdirSync(root);
 function setup(name,sql){
   const file=path.join(home,name);
   fs.mkdirSync(path.dirname(file),{recursive:true});
   execFileSync('/usr/bin/sqlite3',[file,sql]);
 }
 setup('.codex/state_5.sqlite',`create table threads(id,cwd);insert into threads values('${id}','${a}'),('old','${old}');`);
 const uris=[a,b,a,home].map(x=>pathToFileURL(x).href).concat('https://example.org/');
 setup('.gemini/antigravity/conversation_summaries.db',`create table conversation_summaries(conversation_id,workspace_uris);insert into conversation_summaries values('${id}','${JSON.stringify(uris)}');`);
 const matches=['codex','agy','agy'].map((agent,i)=>({id,session:{},row:{agent,kind:i===2?'CLI':'桌面端'}}));
 await sessionDirectories(matches,home);
 assert.deepEqual(matches.map(m=>m.session.roots),[[a],[a,b],undefined]);
 const db=path.join(home,'.codex/state_5.sqlite');
 execFileSync('/usr/bin/sqlite3',[db,'ALTER TABLE threads ADD COLUMN approval_mode TEXT']);
 for(const mode of ['never','on-request','unknown']){
   execFileSync('/usr/bin/sqlite3',[db,`UPDATE threads SET approval_mode='${mode}' WHERE id='${id}'`]);
   const session={};
   await sessionDirectories([{...matches[0],session}],home);
   assert.equal(session.approvalMode,mode==='unknown'?undefined:mode);
   assert.deepEqual(session.roots,[a]);
 }
 execFileSync('/usr/bin/sqlite3',[db,'ALTER TABLE threads ADD COLUMN source TEXT']);
 for(const [source,role] of [['vscode','main'],['{"subagent":{"other":"guardian"}}','guardian'],['{"subagent":{"thread_spawn":{}}}','subagent'],['unknown',undefined]]){
   execFileSync('/usr/bin/sqlite3',[db,`UPDATE threads SET source='${source}',approval_mode='never' WHERE id='${id}'`]);
   const session={};
   await sessionDirectories([{...matches[0],session}],home);
   assert.equal(session.threadRole,role);
   assert.equal(session.approvalMode,'never');
 }
});

test('Claude App 仅关联当前进程、宿主与桥接记录共同确认的目录',t=>{
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'bridge-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const id='12345678-1234-1234-1234-abcdef012345',host='local_'+id,key='A'.repeat(24);
 const root=path.join(home,'work'),dir=path.join(home,'.claude/sessions');
 const base=path.join(home,'Library/Application Support/Claude/claude-code-sessions',id,id);
 for(const d of [dir,root,base])fs.mkdirSync(d,{recursive:true});
 const procStart='Wed Dec 16 12:00:00 2026';
 const row={agent:'claude',kind:'桌面端',pids:[33],starts:[procStart]};
 fs.writeFileSync(path.join(dir,'33.json'),JSON.stringify({pid:33,procStart,sessionId:id,hostSessionId:host,entrypoint:'claude-desktop',bridgeSessionId:'session_'+key,cwd:root}));
 const file=path.join(base,host+'.json');
 const record={recordKind:'ccd',isArchived:false,sessionId:host,cliSessionId:id,cwd:root,bridgeSessionIds:['cse_'+key],
   remoteControlSpawn:{ccrSessionId:'cse_'+key,folder:root,projectThreadChild:true},shellFolders:['/other'],title:'private'};
 function inspect(change){
   fs.writeFileSync(file,JSON.stringify({...record,...change}));
   return sessionInfo(row,home).sessions[0];
 }
 assert.deepEqual(inspect({}),{pid:33,ref:'12345678',status:null,bridge:'project',roots:[root]});
 assert.equal(inspect({cwd:home}).roots,undefined);
 const prefsFile=path.join(home,'Library/Application Support/Claude/claude_desktop_config.json');
 inspect({});
 const active=sessionInfo(row,home);
 const status=preferences=>{
   fs.writeFileSync(prefsFile,JSON.stringify({preferences}));
   return require('./runtime.cjs').claudeFolderStatus(root,[{...row,runtime:active}],home);
 };
 const sessionKey='session_'+key;
 const prefs={remoteSessionFolderGrants:{[sessionKey]:[root]},remoteFolderConsentMemory:[root],
   remoteChatFolderGrants:{secret:{folders:[{display:root}]}}};
 const matched=status(prefs);
 assert.equal(matched.session,'matched');
 assert.equal(matched.memory.direct,true);
 assert.equal(matched.chat,'record');
 assert.ok(!JSON.stringify([matched,active]).includes(key));
 assert.equal(status({...prefs,remoteSessionFolderGrants:{other:[root]}}).session,'record');
 assert.equal(status({...prefs,remoteSessionFolderGrants:{}}).session,'none');
 assert.equal(status({remoteSessionFolderGrants:'bad'}).session,null);
 const v5=path.join(root,'example-project');
 fs.mkdirSync(v5);
 const moved={cwd:v5,folderPlace:{cwd:v5,realPath:v5}};
 assert.deepEqual(inspect(moved).roots,[v5]);
 assert.equal(inspect(moved).appRoot,v5);
 assert.equal(inspect({cwd:v5}).roots,undefined);
 assert.deepEqual(inspect({shellFolders:[v5]}).roots,[root]);
 fs.rmdirSync(v5);
 assert.equal(inspect(moved).roots,undefined);
 for(const change of [{isArchived:true},{cliSessionId:'other'},{sessionId:'other'},{bridgeSessionIds:[]},{remoteControlSpawn:{}}])
   assert.equal(inspect(change).bridge,undefined);
 inspect({});
 assert.equal(sessionInfo({...row,kind:'CLI'},home).sessions[0].bridge,undefined);
 fs.renameSync(file,file+'.old');fs.symlinkSync(file+'.old',file);
 assert.equal(sessionInfo(row,home).sessions[0].bridge,undefined);
});

test('Antigravity WAL 库关闭后无辅助文件，仍可只读匹配会话目录',async t=>{
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wal space-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const root=path.join(home,'example-project'),dir=path.join(home,'.gemini/antigravity');
 fs.mkdirSync(root);fs.mkdirSync(dir,{recursive:true});
 const db=path.join(dir,'conversation_summaries.db');
 const id='abcd0002-1234-4234-8234-abcdef012345';
 const uri=require('node:url').pathToFileURL(root).href;
 require('node:child_process').execFileSync('/usr/bin/sqlite3',[db,`PRAGMA journal_mode=WAL; CREATE TABLE conversation_summaries(conversation_id,workspace_uris); INSERT INTO conversation_summaries VALUES('${id}','["${uri}"]'); PRAGMA wal_checkpoint(TRUNCATE);`]);
 for(const suffix of ["-wal","-shm"])fs.rmSync(db+suffix,{force:true});
 const before=fs.statSync(db);
 const session={};
 await require('./live-sessions.cjs').sessionDirectories([{row:{agent:'agy',kind:'桌面端'},session,id}],home);
 assert.deepEqual(session.roots,[root]);
 assert.equal(fs.statSync(db).mtimeMs,before.mtimeMs);
 assert.deepEqual(fs.readdirSync(dir),['conversation_summaries.db']);
});

test('Claude App 只关联仍存活的直属终端工作目录',t=>{
 const {owners,correlate}=require('./live-sessions.cjs');
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'live-shell-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const v5=path.join(root,'example-project');
 fs.mkdirSync(v5);
 const start='Wed Dec 16 12:00:00 2026';
 const row={id:'app',kind:'桌面端',agent:'claude',pids:[33],starts:[start]};
 const ps='33 1 S '+start+' claude\n34 33 S '+start+' /bin/zsh';
 function read(after,dir=v5){
   const session={pid:33,bridge:'project',roots:[root]};
   const map=new Map([['app',{sessions:[session]}]]);
   correlate(owners([row],ps,map),owners([row],after,map),'p34\0fcwd\0n'+dir+'\0');
   return session.roots;
 }
 assert.deepEqual(read(ps),[root,v5]);
 assert.deepEqual(read(ps.replace('34 33','34 1')),[root]);
 assert.deepEqual(read(ps,path.dirname(root)),[root]);
 assert.deepEqual(read(ps.split('\n')[0]),[root]);
});

test('Claude 仅返回所选目录及最近父级的信任记录，拒绝链接或损坏的配置',t=>{
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'trust-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const parent=path.join(home,'work'),root=path.join(parent,'v5');
 const dir=path.join(home,'Library/Application Support/Claude');
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'claude_desktop_config.json');
 const inspect=()=>require('./runtime.cjs').claudeFolderStatus(root,[],home);
 assert.equal(inspect(),null);
 fs.writeFileSync(file,'{');
 assert.equal(inspect(),null);
 fs.writeFileSync(file,JSON.stringify({preferences:{remoteFolderConsentMemory:[home,parent,root+'-other'],
   remoteFolderConsentMemoryReadOnly:[root],remoteSessionFolderGrants:{private:[parent]},remoteControlPinnedFolders:[root]}}));
 assert.deepEqual(inspect(),{memory:{direct:false,parent},readOnly:{direct:true,parent:null},session:'none',chat:null});
 fs.renameSync(file,file+'.old');fs.symlinkSync(file+'.old',file);
 assert.equal(inspect(),null);
});

test('Claude 桥接批准记录仅匹配完整路径，不把固定目录当作批准，不返回身份信息',t=>{
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'approved-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=path.join(home,'Library/Application Support/Claude'),root=path.join(home,'test');
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'claude_desktop_config.json'),JSON.stringify({preferences:{remoteControlPinnedFolders:[root]}}));
 const read=()=>require('./runtime.cjs').claudeFolderStatus(root,[],home);
 const state=path.join(dir,'remote-control-state.json');
 const write=folders=>fs.writeFileSync(state,JSON.stringify({identities:{privateId:{approvedFolders:folders}}}));
 const base=read();
 assert.ok(!base.approvalRecord);
 write([{channel_id:'secret',path:home},{path:root}]);
 assert.deepEqual(read(),base);
 write([{channel_id:'secret',path:root}]);
 assert.deepEqual(read(),{...base,approvalRecord:true});
 write([]);
 assert.deepEqual(read(),base);
});
