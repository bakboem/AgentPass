'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {fileURLToPath,pathToFileURL}=require('node:url');
const {homedir}=require('node:os');
const run=require('node:util').promisify(require('node:child_process').execFile);
const options={timeout:1500,maxBuffer:8*1024*1024,env:{LC_ALL:'C',TZ:'UTC',PATH:'/usr/bin:/bin:/usr/sbin'}};
const uuid=/^([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.lock$/i;
const sample=async()=> (await run('/bin/ps',['-U',String(process.getuid()),'-o','pid=,ppid=,stat=,lstart=,comm='],options)).stdout;

function owners(rows,ps,runtimes){
  const processes=new Map();
  for(const line of ps.split('\n')){
    const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.{24})\s+(.+)$/);
    if(m&&!m[3].includes('Z'))processes.set(+m[1],{parent:+m[2],start:m[4],cmd:m[5]});
  }
  const map=new Map();
  for(const row of rows){
    if(row.agent==='claude'&&row.kind==='桌面端'){
      for(const session of runtimes?.get(row.id)?.sessions||[]){
        const parent=session.pid;
        if(!session.bridge||!session.roots?.length||processes.get(parent)?.start!==row.starts[row.pids.indexOf(parent)])continue;
        for(const [pid,child] of processes){
          if(child.parent===parent&&['/bin/bash','/bin/zsh','/bin/sh'].includes(child.cmd))
            map.set(pid,{row,start:child.start,parent,session});
        }
      }
      continue;
    }
    if(!['codex','agy'].includes(row.agent))continue;
    row.pids.forEach((pid,i)=>{
      const proc=processes.get(pid);
      if(!proc||proc.start!==row.starts?.[i])return;
      map.set(pid,{row,start:proc.start,parent:pid});
    });
  }
  for(const [pid,proc] of processes){
    const p=map.get(proc.parent);
    if(p?.row.agent!=='agy'||p.parent!==proc.parent)continue;
    const desktop=p.row.kind==='桌面端';
    if(desktop?!proc.cmd.endsWith('/Antigravity.app/Contents/Resources/bin/language_server'):
      path.basename(proc.cmd)!=='language_server')continue;
    map.set(pid,{row:p.row,start:proc.start,parent:proc.parent});
  }
  return map;
}

// Only live numeric file descriptors. Never enumerate on-disk sessions or read lock contents.
function correlate(before,after,output,home=homedir(),onSession=()=>{}){
  const result=new Map(),seen=new Set();
  let pid,fd=false,cwd=false;
  for(const raw of output.split('\0')){
    const field=raw.replace(/^\n/,'');
    if(field.startsWith('p')){pid=Number(field.slice(1));fd=cwd=false;continue;}
    if(field.startsWith('f')){cwd=field==='fcwd';fd=/^f\d+$/.test(field);continue;}
    if((!fd&&!cwd)||!field.startsWith('n/'))continue;
    const source=before.get(pid),current=after.get(pid);
    if(!source||source.row!==current?.row||source.start!==current.start||source.parent!==current.parent)continue;
    const {row}=source;
    if(source.session){
      const session=source.session,root=field.slice(1);
      if(!cwd||session.roots.includes(root)||!root.startsWith(session.roots[0]+'/')||
        root.split('/').some(p=>p.startsWith('.'))||/[\x00-\x1f]/.test(root))continue;
      try{
        if(fs.realpathSync(root)===root&&fs.statSync(root).isDirectory()){
          session.roots.push(root);
          (session.shellRoots??=[]).push(root);
        }
      }catch{}
      continue;
    }
    if(!fd)continue;
    const dir=row.agent==='codex'?'.codex/thread-writer-locks':
      row.kind==='桌面端'?'.gemini/antigravity/presence':'.gemini/antigravity-cli/presence';
    const file=field.slice(1);
    if(path.dirname(file)!==path.join(home,dir))continue;
    const m=path.basename(file).match(uuid);
    const key=row.id+'|'+file;
    if(!m||seen.has(key))continue;
    seen.add(key);
    if(!result.has(row.id))result.set(row.id,[]);
    const session={pid,ref:m[1],source:row.agent==='codex'?'writer':'presence'};
    result.get(row.id).push(session);
    onSession(session,row,m[0].slice(0,-5));
  }
  return result;
}
// Exact live UUIDs only. Query paths, thread roles and approval policy, never titles, messages or recent lists.
async function queryDirectories(file,sql,stat){
  const query=db=>run('/usr/bin/sqlite3',['-init','/dev/null','-readonly','-json',db,sql],
    {...options,timeout:800,maxBuffer:512*1024});
  // Avoid creating sidecars for checkpointed WAL databases. If a writer
  // appears, discard the snapshot and let SQLite read the live journal.
  function stable(){
    if(['-wal','-shm','-journal'].some(suffix=>fs.existsSync(file+suffix)))return false;
    const now=fs.lstatSync(file);
    return ['dev','ino','size','mtimeMs','ctimeMs'].every(field=>stat[field]===now[field]);
  }
  if(stable()){
    const result=await query(pathToFileURL(file).href+'?immutable=1');
    if(stable())return result;
  }
  return query(file);
}
async function sessionDirectories(matches,home=homedir()){
  const groups=new Map();
  for(const {session,row,id} of matches){
    if(!uuid.test(id+'.lock'))continue;
    const db=row.agent==='codex'?'.codex/state_5.sqlite':
      '.gemini/'+(row.kind==='桌面端'?'antigravity':'antigravity-cli')+'/conversation_summaries.db';
    if(!groups.has(db))groups.set(db,new Map());
    const group=groups.get(db);
    if(!group.has(id))group.set(id,[]);
    group.get(id).push(session);
  }
  await Promise.all([...groups].map(async ([db,group])=>{
    try{
      const file=path.join(home,db),stat=fs.lstatSync(file);
      if(!stat.isFile()||stat.uid!==process.getuid()||fs.realpathSync(file)!==file||group.size>256)return;
      const codex=db.startsWith('.codex/');
      const ids=[...group.keys()].map(id=>"'"+id+"'").join(',');
      const query=codex?'SELECT id,cwd AS location FROM threads WHERE id':
        'SELECT conversation_id AS id,workspace_uris AS location FROM conversation_summaries WHERE conversation_id';
      const sql=query+' IN ('+ids+')';
      // Only return a role label. A subagent source can also contain private metadata.
      const role=`CASE WHEN json_valid(source) THEN CASE
        WHEN json_extract(source,'$.subagent.other')='guardian' THEN 'guardian'
        WHEN json_type(source,'$.subagent') IS NOT NULL THEN 'subagent' END
        WHEN source IN ('vscode','cli') THEN 'main' END AS role`;
      // Older databases may lack source or approval_mode. Keep directory lookup available.
      const projections=codex?[`approval_mode,${role},`,'approval_mode,','']:[''];
      let result;
      for(const fields of projections){
        try{
          result=await queryDirectories(file,sql.replace('SELECT id,','SELECT id,'+fields),stat);
          break;
        }catch(e){
          if(!fields||!/no such (column|function): (source|approval_mode|json_)/.test(e.message))throw e;
        }
      }
      for(const {id,location,approval_mode,role} of JSON.parse(result.stdout||'[]')){
        if(codex)for(const session of group.get(id)||[]){
          if(role)session.threadRole=role;
          if(['never','on-request','on-failure','untrusted'].includes(approval_mode))session.approvalMode=approval_mode;
        }
        try{
          const paths=codex?[location]:JSON.parse(location);
          if(!Array.isArray(paths))continue;
          const roots=new Set();
          for(const value of paths){
            try{
              if(typeof value!=='string'||(!codex&&!value.startsWith('file:///')))continue;
              const raw=codex?value:fileURLToPath(value);
              if(!path.isAbsolute(raw)||/[\x00-\x1f]/.test(raw))continue;
              const root=path.resolve(raw);
              if(!root.startsWith(home+'/')||root.startsWith(home+'/Library/')||root===home+'/Library'||
                root.split('/').some(x=>x.startsWith('.'))||fs.realpathSync(root)!==root||!fs.statSync(root).isDirectory())continue;
              roots.add(root);
            }catch{}
          }
          if(roots.size)for(const session of group.get(id)||[])session.roots=[...roots];
        }catch{}
      }
    }catch{
      for(const sessions of group.values())for(const session of sessions)session.directoryUnavailable=true;
    }
  }));
}
async function liveSessions(rows,runtimes){
  try{
    const before=owners(rows,await sample(),runtimes);
    if(!before.size)return new Map();
    const {stdout}=await run('/usr/sbin/lsof',['-nP','-a','-p',[...before.keys()].join(','),'-F0pfn'],
      {...options,env:{...options.env,LC_ALL:'en_US.UTF-8'}});
    const matches=[];
    const result=correlate(before,owners(rows,await sample(),runtimes),stdout,homedir(),
      (session,row,id)=>matches.push({session,row,id}));
    await sessionDirectories(matches);
    return result;
  }catch{return new Map();}
}
module.exports={owners,correlate,liveSessions,sessionDirectories};
