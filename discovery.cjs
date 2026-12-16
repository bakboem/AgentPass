'use strict';
const {windows,windowsProcesses}=require('./platform.cjs');
const {promisify}=require('node:util');
const run=promisify(require('node:child_process').execFile);
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');

function candidates(ps){
  const rows=[];
  for(const line of ps.split('\n')){
    const m=line.match(/^\s*(\d+)\s+(\S+)\s+(.{24})\s+(.+)$/);
    if(!m||m[2].includes('Z'))continue;
    const [,pid,,start,command]=m;
    const base=path.basename(command);
    // The background app server ships its own executable named codex.
    if(base==='codex'&&command.includes('/packages/app-server-daemon/'))continue;
    const agent=base==='codex'?'codex':base==='claude'?'claude':
      base==='agy'||command.endsWith('/Antigravity.app/Contents/MacOS/Antigravity')?'agy':null;
    if(!agent)continue;
    const kind=command.includes('.app/Contents/')?'桌面端':'CLI';
    rows.push({pid:Number(pid),agent,kind,start});
  }
  return rows;
}
function snapshot(rows,output,home=os.homedir()){
  const dirs=new Map(),groups=new Map();
  let pid;
  for(const field of output.split('\0')){
    const f=field.replace(/^\n/,'');
    if(f.startsWith('p')) pid=Number(f.slice(1));
    if(f.startsWith('n/')) dirs.set(pid,f.slice(1));
  }
  for(const row of rows){
    const dir=dirs.get(row.pid);
    // Never infer a project from the home directory, application state or a helper's cwd.
    const root=dir && dir!=='/' && dir!==home && !dir.startsWith(home+'/Library/') &&
      !dir.startsWith(home+'/.') && !/^\/(Applications|System|Library|usr|private\/var\/folders)(\/|$)/.test(dir)
      && !dir.includes(' (deleted)') ? dir:null;
    const key=JSON.stringify([row.agent,row.kind,root,root?row.pid:null]);
    if(!groups.has(key))groups.set(key,{agent:row.agent,kind:row.kind,root,pids:[],starts:[]});
    const g=groups.get(key);g.pids.push(row.pid);g.starts.push(row.start);
  }
  return [...groups.values()].map(({starts,...g})=>({...g,starts,
    id:createHash('sha256').update(JSON.stringify([g,starts])).digest('hex').slice(0,24)
  })).sort((a,b)=>a.agent.localeCompare(b.agent)||a.pids[0]-b.pids[0]);
}
// Keep ps dates stable for PID matching, but read cwd as UTF-8. In the C
// locale macOS lsof escapes non-ASCII bytes even with NUL field separators.
async function workingDirectories(rows){
  const options={timeout:3000,maxBuffer:4*1024*1024,env:{LC_ALL:'en_US.UTF-8',PATH:'/usr/bin:/bin:/usr/sbin'}};
  const result=await run('/usr/sbin/lsof',['-nP','-a','-p',rows.map(r=>r.pid).join(','),'-d','cwd','-F0pn'],options)
    .catch(e=>{if(e.code===1&&!e.killed)return {stdout:e.stdout||''};throw e;});
  return result.stdout;
}
async function discover(){
  if(windows)return snapshot(await windowsProcesses(),'');
  const options={timeout:3000,maxBuffer:4*1024*1024,env:{LC_ALL:'C',TZ:'UTC',PATH:'/usr/bin:/bin:/usr/sbin'}};
  const ps=await run('/bin/ps',['-U',String(process.getuid()),'-o','pid=,stat=,lstart=,comm='],options);
  const rows=candidates(ps.stdout);
  if(!rows.length)return [];
  return snapshot(rows,await workingDirectories(rows));
}
module.exports={candidates,snapshot,discover,workingDirectories};
