'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const run=require('node:util').promisify(require('node:child_process').execFile);
const env={PATH:'/usr/bin:/bin',LC_ALL:'C',TZ:'UTC'};
const modes={
  claude:['permission-mode',['default','manual','plan','auto','acceptEdits','dontAsk','bypassPermissions']],
  codex:['sandbox',['read-only','workspace-write','danger-full-access']],
  agy:['mode',['plan','auto','accept-edits']]
};

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function metadata(file,limit){
  let fd;
  try{
    if(fs.realpathSync(file)!==file)return null;
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.uid!==process.getuid()||stat.nlink!==1||stat.size>limit)return null;
    const buf=Buffer.alloc(stat.size+1);
    if(fs.readSync(fd,buf,0,buf.length,0)!==stat.size)return null;
    return JSON.parse(buf.toString('utf8',0,stat.size));
  }catch{return null;}
  finally{if(fd!==undefined)fs.closeSync(fd);}
}

// Keep full bridge identifiers out of /state, including nested session objects.
const bridgeKeys=new WeakMap();
function claudeFolderStatus(root,rows,home=os.homedir()){
  if(!root?.startsWith(home+'/'))return null;
  const file=path.join(home,'Library/Application Support/Claude/claude_desktop_config.json');
  const prefs=metadata(file,4*1024*1024)?.preferences;
  if(!prefs||typeof prefs!=='object')return null;
  const paths=list=>Array.isArray(list)&&list.every(p=>typeof p==='string'&&path.isAbsolute(p));
  function memory(list){
    if(!paths(list))return null;
    const ancestors=list.filter(p=>p!==root&&path.normalize(p)===p&&root.startsWith(p.endsWith('/')?p:p+'/'));
    return {direct:list.includes(root),parent:ancestors.sort((a,b)=>b.length-a.length)[0]||null};
  }
  function grants(map,chat){
    if(!map||typeof map!=='object'||Array.isArray(map))return null;
    let found=false,unknown=false;
    for(const [key,record] of Object.entries(map)){
      const list=chat?record?.folders:record;
      if(!Array.isArray(list)){unknown=true;continue;}
      const folders=list.map(x=>typeof x==='string'?x:x?.display);
      if(!paths(folders))unknown=true;
      if(!folders.includes(root))continue;
      found=true;
      if(!chat&&rows.some(row=>row.agent==='claude'&&row.kind==='桌面端'&&
        row.runtime.sessions.some(session=>session.roots?.includes(root)&&bridgeKeys.get(session)?.includes(key))))return 'matched';
    }
    return found?'record':unknown?null:'none';
  }
  // Desktop can refresh this cache independently of the preferences file.
  // It lists channel paths, without a lifetime or a verified active account.
  const state=metadata(path.join(path.dirname(file),'remote-control-state.json'),4*1024*1024);
  const identities=state?.identities;
  const approved=identities&&typeof identities==='object'&&!Array.isArray(identities)&&
    Object.values(identities).some(i=>Array.isArray(i?.approvedFolders)&&
      i.approvedFolders.some(f=>f?.path===root&&typeof f.channel_id==='string'&&f.channel_id.length>0));
  return {...(approved?{approvalRecord:true}:{}),memory:memory(prefs.remoteFolderConsentMemory),readOnly:memory(prefs.remoteFolderConsentMemoryReadOnly),
    session:grants(prefs.remoteSessionFolderGrants,false),chat:grants(prefs.remoteChatFolderGrants,true)};
}

// Look up one exact host filename under account directories, never list conversations.
function desktopBridge(data,home){
  const {hostSessionId:host,bridgeSessionId:bridge,cwd}=data;
  if(data.entrypoint!=='claude-desktop'||typeof host!=='string'||!host.startsWith('local_')||
    !uuid.test(host.slice(6))||typeof bridge!=='string'||!/^session_[a-z0-9]{24}$/i.test(bridge))return;
  const base=path.join(home,'Library/Application Support/Claude/claude-code-sessions');
  const dirs=dir=>fs.readdirSync(dir,{withFileTypes:true}).filter(d=>d.isDirectory()&&uuid.test(d.name));
  try{
    if(fs.realpathSync(base)!==base)return;
    const matches=[];
    for(const account of dirs(base)){
      const parent=path.join(base,account.name);
      for(const org of dirs(parent)){
        const file=path.join(parent,org.name,host+'.json');
        if(fs.existsSync(file))matches.push(file);
      }
    }
    if(matches.length!==1)return;
    const record=metadata(matches[0],2*1024*1024);
    const spawn=record?.remoteControlSpawn;
    const key='cse_'+bridge.slice(8);
    if(record?.recordKind!=='ccd'||record.isArchived!==false||record.sessionId!==host||
       record.cliSessionId!==data.sessionId||spawn?.ccrSessionId!==key||
       !Array.isArray(record.bridgeSessionIds)||!record.bridgeSessionIds.includes(key))return;
    const result={projectChild:spawn.projectThreadChild===true};
    const place=record.folderPlace;
    const current=record.cwd;
    const initial=cwd===current&&cwd===spawn.folder;
    const moved=current!==spawn.folder&&current===place?.cwd&&current===place?.realPath&&
      (cwd===spawn.folder||cwd===current);
    if((initial||moved)&&typeof current==='string'&&current.startsWith(home+'/')&&
      !current.startsWith(home+'/Library/')&&current!==home+'/Library'&&!current.split('/').some(p=>p.startsWith('.'))&&
      !/[\x00-\x1f]/.test(current)&&fs.realpathSync(current)===current&&fs.statSync(current).isDirectory()){
      result.root=current;
      result.moved=moved;
    }
    return result;
  }catch{return;}
}
function registration(pid,started,home=os.homedir(),desktop=false){
  if(!Number.isSafeInteger(pid)||pid<1||typeof started!=='string'||started.length!==24)return null;
  const data=metadata(path.join(home,'.claude','sessions',pid+'.json'),65536);
  if(!data||data.pid!==pid||data.procStart!==started||typeof data.sessionId!=='string'||!uuid.test(data.sessionId))return null;
  const session={pid,ref:data.sessionId.slice(0,8),status:['idle','waiting','busy','running'].includes(data.status)?data.status:null};
  const bridge=desktop&&desktopBridge(data,home);
  if(bridge){
    bridgeKeys.set(session,[data.bridgeSessionId,'cse_'+data.bridgeSessionId.slice(8)]);
    session.bridge=bridge.projectChild?'project':'remote';
    if(bridge.root)session.roots=[bridge.root];
    if(bridge.moved)session.appRoot=bridge.root;
  }
  return session;
}
function sessionInfo(row,home){
  const sessions=[];
  if(row.agent==='claude')for(const [i,pid] of (row.pids||[]).entries()){
    const session=registration(pid,row.starts?.[i],home,row.kind==='桌面端');
    if(session)sessions.push(session);
  }
  return {sessions,verified:false};
}
function launchMode(agent,args){
  const [flag,choices]=modes[agent];
  const tokens=args.split(/\s+/);
  const end=tokens.findIndex(t=>['--','-p','--print','--prompt','--settings'].includes(t));
  const flags=tokens.slice(0,end===-1?tokens.length:end);
  const found=[];
  for(const [i,t] of flags.entries()){
    if(t==='--'+flag)found.push(flags[i+1]);
    if(t.startsWith('--'+flag+'='))found.push(t.slice(flag.length+3));
  }
  return found.length===1&&choices.includes(found[0])?found[0]:null;
}
// Explicit user action only. Never send argv, paths, conversation text or tokens to the browser.
async function checkLaunch(row){
  if(row.pids?.length!==1||!row.starts?.length||!Object.hasOwn(modes,row.agent)||
    (row.kind==='桌面端'&&row.agent!=='claude'))return {mode:null};
  const pid=row.pids[0];
  if(!Number.isSafeInteger(pid)||pid<1)return {mode:null};
  try{
    const {stdout}=await run('/bin/ps',['-p',String(pid),'-o','lstart=,args='],{env,timeout:1800,maxBuffer:256*1024});
    if(stdout.slice(0,24)!==row.starts[0])return {mode:null};
    return {mode:launchMode(row.agent,stdout.slice(24).trim())};
  }catch{return {mode:null};}
}
function threadScope(entry,agents){
  const online=agents.filter(r=>r.agent===entry.agent);
  const compatible=online.filter(r=>r.agent!=='agy'||r.kind==='CLI');
  const matching=compatible.filter(r=>!entry.root||r.root===entry.root||r.root?.startsWith(entry.root+'/'));
  const count=matching.reduce((n,r)=>n+(r.runtime?.sessions.length||0),0);
  const result=(state,reason)=>({verified:false,state,reason});
  if(!online.length)return entry.agent==='agy'?
    result('noCli','未检测到 Antigravity CLI 进程。'):result('offline','未检测到对应 Agent 的在线进程。');
  if(!compatible.length)return result('noCli','仅检测到 Antigravity 桌面端，无法确认 CLI 是否加载规则。');
  if(!matching.length)return result('noMatch','没有可与此目录匹配的在线工作目录。');
  if(count)return result('session','识别到 '+count+' 个候选会话，但没有逐条权限结果。');
  if(matching.some(r=>r.kind==='CLI'))return result('cli','检测到 CLI 进程，尚未取得对应线程的实际权限。');
  return result('desktop','仅识别到桌面端进程，尚未核实线程权限。');
}
// Antigravity transfers target CLI settings even when initiated on the desktop card.
function cardScope(row,agents){
  if(row.agent==='agy'&&row.kind==='桌面端'&&agents.some(r=>r.agent==='agy'&&r.kind==='CLI'))
    return {verified:false,state:'separate',reason:'另有 CLI 在线，请在 CLI 卡片核对。桌面端是否采用相同规则仍未知。'};
  return threadScope({agent:row.agent},[row]);
}
module.exports={claudeFolderStatus,registration,sessionInfo,launchMode,checkLaunch,threadScope,cardScope};
