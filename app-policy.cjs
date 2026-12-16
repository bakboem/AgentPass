'use strict';
const {windows,owned}=require('./platform.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {fileURLToPath}=require('node:url');
const {randomUUID,createHash}=require('node:crypto');
const {validateRoot}=require('./directory.cjs');
const {messageFor}=require('./messages.js');
const {confirmNative}=require('./native.cjs');
const {ledgerPath}=require('./storage.cjs');

// Antigravity App 2.41: the sandboxed Default is displayed as Request Review.
const presets={review:'AGENT_PERMISSION_PRESET_DEFAULT',auto:'AGENT_PERMISSION_PRESET_AUTO',turbo:'AGENT_PERMISSION_PRESET_TURBO'};
const labels={inherit:'跟随全局',review:'Request Review',auto:'Auto',turbo:'Turbo',unknown:'未识别'};
function mode(value){
  if(value===undefined)return 'inherit';
  if(value==='AGENT_PERMISSION_PRESET_REQUEST_REVIEW')return 'review';
  return Object.keys(presets).find(key=>presets[key]===value)||'unknown';
}
const groups=[
  ['Git 查询','查看仓库和提交信息',['git status','git diff --stat','git log --oneline','git worktree list']],
  ['Git 提交与推送','可运行钩子、改写提交或强制推送',['git commit','git push']],
  ['Pull Request','可创建或合并远程 PR',['gh pr create','gh pr merge']],
  ['工作树','可创建工作树或强制移除含改动的工作树',['git worktree add','git worktree remove']],
  ['本地分支','可删除多个分支，附加参数可能强制删除',['git branch -d']],
  ['构建与测试','可执行项目定义的任意脚本',['npm run build','npm test']],
  ['复合命令检查','仅查看，不提供通用切换或删除目录授权',['cd','rmdir']]
];
const rule=cmd=>'command('+cmd+')';
const hash=s=>createHash('sha256').update(s).digest('hex');
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const invalid=()=>{throw Error('无法识别 App 权限格式，请在 Settings → Projects 核对');};
function read(file){
  const s=fs.lstatSync(file);
  if(!s.isFile()||s.nlink!==1||s.size>2000000||fs.realpathSync(file)!==file||!owned(file,s)||(!windows&&(s.mode&0o022)))throw Error('配置路径或文件权限异常');
  const raw=fs.readFileSync(file,'utf8');
  let data;
  try{data=JSON.parse(raw);}catch{invalid();}
  if(!object(data))invalid();
  return {file,data,raw,mode:s.mode&0o777,identity:[s.dev,s.ino,s.birthtimeMs,s.mtimeMs]};
}
function replace(file,raw,mode,check){
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,raw,{flag:'wx',mode});
  try{check(tmp);fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
}
function findProject(dir,root,load=read){
  const matches=[];
  for(const name of fs.readdirSync(dir)){
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/i.test(name))continue;
    const project=load(path.join(dir,name)),p=project.data;
    const resources=p.projectResources?.resources;
    if(!Array.isArray(resources)||!resources.some(r=>{
      const uri=r?.gitFolder?.folderUri??r?.folderUri;
      if(typeof uri!=='string'||!uri.startsWith('file:///'))return false;
      return path.resolve(fileURLToPath(uri))===root;
    }))continue;
    if(resources.length!==1||p.id+'.json'!==name||p.isWorkspaceOnly!==false)
      throw Error('仅支持单目录的独立 App 项目');
    matches.push(project);
  }
  if(matches.length!==1)throw Error(matches.length?'多个 App 项目使用同一目录，请在 App 中管理':'未找到对应的 App 项目，请选择已在 App 中打开过的项目根目录');
  return matches[0];
}
function permissions(value){
  if(!object(value)||Object.entries(value).some(([k,v])=>!['allow','ask','deny'].includes(k)||
    !Array.isArray(v)||v.some(x=>typeof x!=='string')))invalid();
  return value;
}
function prefix(allow=[],cmd){
  const parts=cmd.split(' ');
  while(parts.length){
    const candidate=rule(parts.join(' '));
    if(allow.includes(candidate))return candidate;
    parts.pop();
  }
  return allow.includes('command(*)')?'command(*)':'';
}
function appPolicy(home=require('node:os').homedir(),confirm=confirmNative){
  const dir=path.join(home,'.gemini','config');
  let busy=false;
  function inspect(value,load=read){
    const root=validateRoot(value,home);
    const project=findProject(path.join(dir,'projects'),root,load);
    const global=load(path.join(dir,'config.json'));
    const wrapper=project.data.permissionGrants;
    if(!object(wrapper)||wrapper.v2Migrated!==true||
      Object.keys(wrapper).some(k=>!['permissionGrants','v2Migrated'].includes(k)))invalid();
    const local=permissions(wrapper.permissionGrants===undefined?{}:wrapper.permissionGrants);
    const shared=permissions(global.data.userSettings?.globalPermissionGrants);
    const blocked=[local,shared].some(p=>p.ask?.length||p.deny?.length);
    const receipt=path.join(home,'.agentpass','app-grants.json');
    const saved=fs.existsSync(receipt)?load(ledgerPath(home,'app-grants')):null;
    const key=hash(project.file+'\0'+root);
    const snapshot=hash(JSON.stringify([project.identity,project.raw]));
    const receiptData=saved?.data[key]?.[snapshot]??[];
    const managed=Array.isArray(receiptData)?receiptData:receiptData.commands;
    const original=receiptData.original;
    if(original!==undefined&&original!==null&&mode(original)==='unknown')invalid();
    const settings=project.data.settings;
    const preset=object(settings)?mode(settings.permissionPreset):'unknown';
    const globalPreset=mode(global.data.userSettings.permissionPreset);
    const presetManaged=original!==undefined;
    if(!Array.isArray(managed))invalid();
    const items=groups.flatMap(([group,risk,commands],i)=>commands.map(cmd=>({
      group,risk,cmd,local:prefix(local.allow,cmd),shared:prefix(shared.allow,cmd),
      managed:i!==groups.length-1&&managed.includes(cmd)&&!!local.allow?.includes(rule(cmd)),
      enabled:i!==groups.length-1&&!blocked&&!prefix(local.allow,cmd)&&!prefix(shared.allow,cmd)
    })));
    const version=hash(JSON.stringify([root,project.file,snapshot,global.raw,receiptData]));
    return {project,local,saved,key,snapshot,receiptData,original,view:{root,file:project.file,version,items,blocked,preset,globalPreset,presetManaged}};
  }
  // Receipts are keyed by project file and canonical root. Only return
  // matching, current snapshots, including projects without a running CLI.
  function recovery(onUnavailable=()=>{}){
    const receipt=path.join(home,'.agentpass','app-grants.json');
    if(!fs.existsSync(receipt))return [];
    // Cache only within this read-only scan. Undo always re-reads from disk.
    const cache=new Map();
    function load(file){
      if(!cache.has(file))cache.set(file,read(file));
      return cache.get(file);
    }
    const records=load(ledgerPath(home,'app-grants')).data;
    const projects=path.join(dir,'projects');
    const rows=[];
    for(const name of fs.readdirSync(projects)){
      if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/i.test(name))continue;
      try{
        const file=path.join(projects,name);
        const resources=load(file).data.projectResources?.resources;
        if(!Array.isArray(resources)||resources.length!==1)continue;
        const uri=resources[0]?.gitFolder?.folderUri??resources[0]?.folderUri;
        if(typeof uri!=='string'||!uri.startsWith('file:///'))continue;
        const root=path.resolve(fileURLToPath(uri));
        const id=hash(file+'\0'+root);
        if(!Object.hasOwn(records,id))continue;
        const {view}=inspect(root,load);
        const count=view.items.filter(item=>item.managed).length+Number(view.presetManaged);
        if(count)rows.push({id,root,agent:'agy',app:true,version:view.version,restricted:view.presetManaged,
          eligible:true,found:count,expected:count,parents:[],other:view.items.some(item=>item.shared)});
      }catch{onUnavailable();}
    }
    return rows;
  }
  async function change({root,version,selected=[],newPreset,acceptTurbo,language},undo){
    if(busy)throw Error('请先完成 App 授权确认');
    busy=true;
    try{
      const current=()=>{
        const state=inspect(root);
        if(state.view.version!==version)throw Error('配置已变化，请重新查看');
        return state;
      };
      const {project,view,local,saved,key,snapshot,receiptData,original}=current();
      const settings=project.data.settings;
      const requested=undo?(view.presetManaged?mode(original??undefined):undefined):newPreset;
      const changing=requested!==undefined&&requested!==view.preset;
      if(changing){
        if(view.preset==='unknown'||typeof requested!=='string'||(requested!=='inherit'&&!Object.hasOwn(presets,requested)))
          throw Error('无法识别项目审批模式');
        if(!undo&&view.blocked)throw Error('存在询问或拒绝规则，请先在 App 内核对');
      }
      const effective=requested==='inherit'?view.globalPreset:requested;
      const turbo=changing&&effective==='turbo';
      if(turbo&&!undo&&acceptTurbo!==true)throw Error('请先确认 Turbo 的风险');
      const previous=view.items.filter(x=>x.managed).map(x=>x.cmd);
      const commands=undo?previous:view.items.filter(x=>x.enabled&&Array.isArray(selected)&&selected.includes(x.cmd)).map(x=>x.cmd);
      if((!commands.length&&!changing)||(!undo&&(!Array.isArray(selected)||commands.length!==selected.length)))throw Error('请选择可新增的命令，或重新查看配置');
      const rules=commands.map(rule);
      const t=key=>messageFor(language,key);
      const message=['Antigravity App · '+(undo?t('撤销'):t('调整'))+t('项目权限（实验性）'),view.root,
        changing?t('项目默认模式 · ')+t(labels[view.preset])+' → '+t(labels[requested])+(requested==='inherit'?'（'+t(labels[effective])+'）':''):'',
        turbo?t('警告：Turbo 关闭终端沙箱，可访问整个文件系统，命令默认无需确认。'):'',
        ...rules,t('影响整个项目，可能与 CLI 共享。当前对话可覆盖项目默认模式。'),
        rules.length?t('命令前缀包含后续参数，可能允许强制删除、推送或执行脚本。'):'',project.file].filter(Boolean).join('\n');
      if(!await confirm(message,language))throw Error('已取消，未修改配置');
      current();
      // Avoid rewriting a project with numeric values that JSON would silently round.
      JSON.parse(project.raw,(_,v)=>{if(typeof v==='number'&&!Number.isSafeInteger(v))invalid();return v;});
      if(undo)require('./storage.cjs').backup(home,{agent:'Antigravity App',root:view.root,commands:previous,preset:view.preset});
      const prior=view.presetManaged?original:settings?.permissionPreset??null;
      if(changing){
        if(requested==='inherit')delete settings.permissionPreset;
        else settings.permissionPreset=undo?original:presets[requested];
      }
      if(rules.length){
        local.allow=undo?local.allow.filter(x=>!rules.includes(x)):[...(local.allow||[]),...rules];
        project.data.permissionGrants.permissionGrants=local;
      }
      const raw=JSON.stringify(project.data,null,2)+'\n';
      replace(project.file,raw,project.mode,tmp=>{
        if(!undo){
          // Keep the previous receipt valid until the staged file is published.
          const file=ledgerPath(home,'app-grants');
          const records=saved?.data||{};
          const next=hash(JSON.stringify([read(tmp).identity,raw]));
          const updated={commands:[...previous,...commands]};
          if((changing||view.presetManaged)&&(settings?.permissionPreset??null)!==prior)updated.original=prior;
          records[key]={[snapshot]:receiptData,[next]:updated};
          replace(file,JSON.stringify(records),0o600,()=>{
            if((fs.existsSync(file)?read(file).raw:undefined)!==saved?.raw)throw Error('撤销记录已变化，请重试');
          });
        }
        current();
      });
      if(read(project.file).raw!==raw)throw Error('App 已再次更新配置，请重新核对');
      return inspect(root).view;
    }finally{busy=false;}
  }
  return {recovery,preview:({root})=>inspect(root).view,apply:data=>change(data,false),undo:data=>change(data,true)};
}
module.exports={appPolicy};
