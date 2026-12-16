'use strict';
const {windows,shell,readInput}=require('./platform.cjs');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {promisify}=require('node:util');
const run=promisify(require('node:child_process').execFile);
const {messageFor}=require('./messages.js');
const {confirmNative}=require('./native.cjs');
const {validateRoot}=require('./directory.cjs');
const labels={agy:'Antigravity CLI',claude:'Claude Code',codex:'Codex'};
const agents=Object.keys(labels);
const unsafe=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
function locate(home=os.homedir(),search=process.env.PATH||''){
  const paths=new Set([...search.split(path.delimiter),path.join(home,'.local/bin'),'/opt/homebrew/bin','/usr/local/bin']);
  const found={};
  for(const agent of agents){
    for(const dir of paths){
      if(!path.isAbsolute(dir)||unsafe.test(dir))continue;
      const bin=path.join(dir,windows?agent+'.exe':agent);
      try{
        const real=fs.realpathSync(bin),s=fs.statSync(real);
        if(unsafe.test(real)||!s.isFile()||(windows?real!==bin:(![0,process.getuid()].includes(s.uid)||(s.mode&0o022))))continue;
        fs.accessSync(real,fs.constants.X_OK);
        found[agent]={bin,real,identity:[s.dev,s.ino,s.size,s.mtimeMs]};
        break;
      }catch{}
    }
  }
  return found;
}
async function openTerminal({bin,root}){
  if(windows)return shell(`$job=${readInput} | ConvertFrom-Json
    Start-Process -FilePath $job.bin -WorkingDirectory $job.root`,JSON.stringify({bin,root}),12000);
  const script=`on run argv
    set cmd to "cd -- " & quoted form of (item 1 of argv) & " && " & quoted form of (item 2 of argv)
    tell application id "com.apple.Terminal"
      do script cmd
      activate
    end tell
  end run`;
  await run('/usr/bin/osascript',['-e',script,'--',root,bin],{timeout:12000});
}
function cliManager({scan,directories,home=os.homedir(),find=()=>locate(home),confirm=confirmNative,open=openTerminal,now=Date.now}){
  let busy=false;
  const pending=new Map(),attempts=new Map();
  const key=(a,r)=>JSON.stringify([a,r]);
  function state(rows,entries){
    const installed=find();
    const roots=[...new Set([...entries,...rows].map(x=>x.root).filter(Boolean))].filter(root=>{
      try{return validateRoot(root,home)===root;}catch{return false;}
    });
    const active=rows.filter(r=>r.kind==='CLI');
    for(const [id,until] of pending){
      if(active.some(r=>key(r.agent,r.root)===id)||now()>=until)pending.delete(id);
    }
    for(const [id,attempt] of attempts){
      if(active.some(r=>key(r.agent,r.root)===id))attempt.outcome='seen';
      else if(attempt.outcome==='sent'&&!pending.has(id))attempt.outcome='timeout';
      if(!roots.includes(attempt.root))attempts.delete(id);
    }
    const targets=roots.flatMap(root=>agents.map(agent=>{
      const registered=entries.find(e=>e.agent===agent&&e.root===root);
      const online=active.some(r=>r.agent===agent&&r.root===root);
      const status=online?'online':pending.has(key(agent,root))?'pending':!installed[agent]?'missing':'ready';
      return {agent,root,status,attempt:attempts.get(key(agent,root)),registered:!!registered,checked:registered?.state==='配置已核对'};
    }));
    return {targets,installed:Object.keys(installed),bins:installed};
  }
  async function plan(items){
    const {targets,bins}=state(await scan(),directories.list());
    return items.map(item=>{
      const t=targets.find(x=>x.agent===item?.agent&&x.root===item?.root);
      if(!t||t.status!=='ready')throw Error('目录、CLI 或运行状态已变化，请刷新后重试');
      const s=fs.statSync(t.root);
      const {attempt,...target}=t;
      return {...target,...bins[t.agent],dirId:[s.dev,s.ino]};
    });
  }
  async function start(items,language){
    if(busy)throw Error('请先完成当前启动确认');
    if(!Array.isArray(items)||!items.length||items.length>3||new Set(items.map(i=>i?.agent)).size!==items.length)
      throw Error('每个厂商一次只能选择一个目录');
    busy=true;
    try{
      const jobs=await plan(items);
      const message=jobs.map(j=>[labels[j.agent],j.root,j.bin].join('\n')).join('\n\n');
      if(!await confirm(messageFor(language,'在终端打开以下交互式 CLI？')+'\n\n'+message+
        '\n\n'+messageFor(language,'可能触发项目钩子、登录、钥匙串或终端自动化提示。不会发送任务。启动后仍需在会话内核对权限。'),language))return {cancelled:true};
      const results=[];
      for(const job of jobs){
        const remember=outcome=>attempts.set(key(job.agent,job.root),{root:job.root,at:now(),outcome});
        let opening=false;
        try{
          const [current]=await plan([job]);
          if(JSON.stringify(job)!==JSON.stringify(current))throw Error();
          opening=true;
          await open(job);
          remember('sent');
          pending.set(key(job.agent,job.root),now()+20000);
          results.push({agent:job.agent,sent:true});
        }catch(e){
          remember(!opening?'changed':e.stderr?.includes('-1743')?'denied':'failed');
          results.push({agent:job.agent,sent:false});
        }
      }
      return {results};
    }finally{busy=false;}
  }
  return {start,inspect(rows,entries){const {targets,installed}=state(rows,entries);return {targets,installed};}};
}
module.exports={cliManager,locate};
