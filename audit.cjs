'use strict';
const path=require('node:path'),fs=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const {fileURLToPath}=require('node:url');
const {execFile}=require('node:child_process');
const {python,windows,owned,permittedRoot}=require('./platform.cjs');
const {ancestor}=require('./recovery.cjs');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const array=v=>Array.isArray(v)?v:[];
const values=v=>v&&typeof v==='object'?Object.values(v):[];
function clean(root){
  if(typeof root!=='string'||root.length>2048||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(root))return;
  if(windows&&!/^[a-z]:[\\/]/i.test(root)||!path.isAbsolute(root))return;
  return path.resolve(root);
}
function uri(value){
  if(typeof value!=='string'||!/^file:\/\/\//i.test(value))return;
  try{return clean(fileURLToPath(value));}catch{}
}
function checked(file,limit=4*1024*1024){
  let s;
  try{s=fs.lstatSync(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!s.isFile()||s.nlink!==1||s.size>limit||fs.realpathSync(file)!==file||!owned(file,s))throw Error('配置路径或文件权限异常');
  return s;
}
function read(file){
  return checked(file)?new TextDecoder('utf8',{fatal:true}).decode(fs.readFileSync(file)):null;
}
function metadata(input){
  return new Promise((resolve,reject)=>{
    const child=execFile(python(),['-I','-X','utf8',path.join(__dirname,'audit-meta.py')],
      {timeout:8000,windowsHide:true,maxBuffer:8*1024*1024},(err,out)=>{
        if(err)return reject(err);
        try{resolve(JSON.parse(out));}catch(e){reject(e);}
      });
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
  });
}
function fileFor(home,agent){
  return path.join(home,agent==='agy'?'.gemini/antigravity-cli/settings.json':'.claude/settings.json');
}
function target(agent,rule){
  if(typeof rule!=='string')return;
  const match=agent==='agy'?rule.match(/^(read_file|write_file)\((.+)\)$/):
    rule.match(/^(Read|Edit)\((\/\/.*)\/\*\*\)$/);
  if(!match||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(rule))return;
  let root=match[2];
  if(agent==='claude'){
    root=root.slice(1);
    if(windows)root=root.replace(/^\/([a-z])\//i,'$1:/');
  }
  if(/[*?{}\[\]!]/.test(root)||root.split(/[\\/]/).includes('..'))return;
  return clean(root);
}
// Only exact user-level directory allows have an independent removal operation.
function grants(home,agent,records){
  const file=fileFor(home,agent),raw=read(file);
  if(!raw)return [];
  const data=JSON.parse(raw),allowed=data.permissions?.allow??[];
  if(!Array.isArray(allowed))throw Error('无法核实目录或配置');
  const managed=new Set(agent==='agy'?records.filter(r=>r.agent===agent).flatMap(r=>r.owned):[]);
  const result=new Map();
  for(const rule of allowed){
    const root=target(agent,rule);
    if(!root||managed.has(rule))continue;
    if(!result.has(root))result.set(root,[]);
    result.get(root).push(rule);
  }
  return [...result].map(([root,rules])=>({file,raw,data,root,rules,revision:hash([agent,root,rules])}));
}
async function audit(home,records,items){
  const errors=new Set(),rows=new Map(),times=new Map(),roots=new Set(items.map(i=>i.root));
  const key=(agent,root)=>agent+'\0'+root;
  function add(agent,value,source,extra={}){
    const root=clean(value);
    if(!root)return;
    roots.add(root);
    const id=hash([agent,root,source]);
    rows.set(id,{id,agent,root,source,native:true,eligible:false,parents:[],...extra});
  }
  function attempt(name,fn,fallback){
    try{return fn();}catch{errors.add(name);return fallback;}
  }
  const json=(name,file)=>attempt(name,()=>JSON.parse(read(path.join(home,file))??'{}')||{},{});
  const desktop=windows?'AppData/Roaming/Claude':'Library/Application Support/Claude';
  const prefs=json('Claude App',desktop+'/claude_desktop_config.json').preferences||{};
  for(const field of ['remoteFolderConsentMemory','remoteFolderConsentMemoryReadOnly'])
    for(const root of array(prefs[field]))add('claude',root,'Claude App');
  for(const entry of [...values(prefs.remoteSessionFolderGrants),...values(prefs.remoteChatFolderGrants)])
    for(const f of array(entry?.folders??entry))add('claude',f?.display??f,'Claude App');
  for(const identity of values(json('Claude App',desktop+'/remote-control-state.json').identities))
    for(const f of array(identity?.approvedFolders))add('claude',f?.path,'Claude App');
  for(const [root,p] of Object.entries(json('Claude Code','.claude.json').projects||{})){
    if(!clean(root))continue;
    roots.add(clean(root));
    if(p?.hasTrustDialogAccepted===true)add('claude',root,'Claude Code');
  }
  for(const agent of ['claude','agy']){
    const source=agent==='agy'?'Antigravity CLI':'Claude Settings';
    for(const g of attempt(source,()=>grants(home,agent,records),[])){
      add(agent,g.root,source,{eligible:permittedRoot(g.root,home)&&lossless(g.raw,g.data),revision:g.revision,expected:g.rules.length});
    }
  }
  const projects=path.join(home,'.gemini/config/projects');
  if(fs.existsSync(projects))attempt('Antigravity App',()=>{
    if(fs.realpathSync(projects)!==projects)throw Error();
    for(const name of fs.readdirSync(projects)){
      if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/i.test(name))continue;
      const p=json('Antigravity App','.gemini/config/projects/'+name);
      for(const resource of array(p.projectResources?.resources)){
        const root=uri(resource?.gitFolder?.folderUri??resource?.folderUri);
        if(!root)continue;
        roots.add(root);
        const count=array(p.permissionGrants?.permissionGrants?.allow).length+Number(!!p.settings?.permissionPreset);
        if(count>(items.find(i=>i.app&&i.root===root)?.expected||0))add('agy',root,'Antigravity App');
      }
    }
  });
  const files=[],uncertain=new Set();
  for(const [agent,name] of [['codex','.codex/state_5.sqlite'],['agy','.gemini/antigravity/conversation_summaries.db'],['agy','.gemini/antigravity-cli/conversation_summaries.db']]){
    const file=path.join(home,name);
    attempt(agent,()=>{
      if(!checked(file,Infinity))return;
      const wal=!!checked(file+'-wal',Infinity)?.size;
      if(wal&&!checked(file+'-shm',Infinity)){uncertain.add(agent);errors.add(agent);}
      files.push([agent,file,wal&&!uncertain.has(agent)]);
    });
  }
  const toml=attempt('Codex',()=>read(path.join(home,'.codex/config.toml'))||'','');
  try{
    const meta=await metadata({files,toml});
    for(const e of meta.errors)errors.add(e);
    for(const root of meta.trusted){
      const change=codexChange(home,toml,root);
      add('codex',root,'Codex',{eligible:!!change,revision:change?.revision,restricted:true});
    }
    for(const [agent,value,t] of meta.activity){
      const root=uri(value)||clean(value);
      if(!root)continue;
      roots.add(root);
      const ms=t<1e11?t*1000:t;
      if(ms>1e12&&ms<=Date.now()&&!uncertain.has(agent))times.set(key(agent,root),Math.max(ms,times.get(key(agent,root))||0));
    }
  }catch{errors.add('Codex / Antigravity');}
  // Probe only known local project roots, never recurse into the user's home.
  for(const root of roots){
    if(!permittedRoot(root,home)||!fs.existsSync(root)||!attempt('Projects',()=>fs.realpathSync(root)===root,false))continue;
    for(const name of ['settings.json','settings.local.json']){
      const allowed=array(json('Claude Code',path.relative(home,path.join(root,'.claude',name))).permissions?.allow);
      const existing=name==='settings.local.json'?records.find(r=>r.root===root&&r.agent==='claude')?.owned||[]:[];
      if(allowed.some(rule=>!existing.includes(rule)))add('claude',root,'Claude Project');
    }
  }
  const all=[...items,...rows.values()];
  for(const row of all){
    const {agent,root}=row;
    row.last=times.get(key(agent,root))||null;
    try{
      if(permittedRoot(root,home)){
        const s=fs.lstatSync(root);
        row.location=s.isDirectory()&&fs.realpathSync(root)===root?'present':'unknown';
      }else row.location='unknown';
    }catch(e){row.location=e.code==='ENOENT'?'missing':'unknown';}
    const same=all.filter(other=>other.agent===agent&&other!==row);
    row.parents=[...new Set([...row.parents,...same.filter(o=>ancestor(o.root,root)).map(o=>o.root)])];
    row.broad=same.some(o=>ancestor(root,o.root))||root===home||ancestor(root,home);
    if(same.some(o=>o.root===root))row.other=true;
  }
  return {items:all,errors:[...errors]};
}
module.exports={audit,grants,hash,read};

// Compare tokens before rewriting JSON. Refuse duplicate keys and lossy numbers.
function lossless(raw,data){
  const tokens=s=>s.match(/"(?:\\.|[^"\\])*"|[^\s"]/g)?.map(t=>t.startsWith('"')?JSON.stringify(JSON.parse(t)):t).join('');
  return tokens(raw)===tokens(JSON.stringify(data));
}
function planNative(home,records,{agent,id,revision,root}){
  if(!['claude','agy'].includes(agent))throw Error('未知 Agent');
  const source=agent==='agy'?'Antigravity CLI':'Claude Settings';
  const item=grants(home,agent,records).find(g=>hash([agent,g.root,source])===id);
  if(!item||item.root!==root||!permittedRoot(item.root,home)||item.revision!==revision)throw Error('预览已变化，请重新核对');
  if(!lossless(item.raw,item.data))throw Error('请在客户端核对');
  return item;
}
module.exports.planNative=planNative;

// Support only direct project tables. Reparse both documents before committing.
function codexChange(home,raw,root){
  if(!raw||!clean(root)||clean(root)!==root||!permittedRoot(root,home))return;
  const lines=raw.split('\n');
  let inside=false,index=-1;
  for(const [i,line] of lines.entries()){
    const s=line.trim();
    if(s.startsWith('['))inside=s==='[projects.'+JSON.stringify(root)+']'||s==="[projects.'"+root+"']";
    else if(inside&&/^trust_level\s*=\s*(?:"trusted"|'trusted')\s*(?:#.*)?$/.test(s)){
      if(index!==-1)return;
      index=i;
    }
  }
  if(index===-1)return;
  lines[index]=lines[index].replace('trusted','untrusted');
  return {file:path.join(home,'.codex/config.toml'),raw,root,next:lines.join('\n'),revision:hash([root,lines[index]])};
}
module.exports.codexPlan=async function(home,{root,id,revision}){
  if(hash(['codex',root,'Codex'])!==id)throw Error('配置已变化');
  const raw=read(path.join(home,'.codex/config.toml'));
  const item=codexChange(home,raw,root);
  if(!item||revision!==item.revision||await metadata({toml:raw,change:root,next:item.next})!==true)throw Error('预览已变化，请重新核对');
  return item;
};
