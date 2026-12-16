'use strict';
const {windows,owned,permittedRoot,claudePath,python}=require('./platform.cjs');
const fs=require('node:fs');
const codex=require('./codex-commands.cjs');
const {ledgerPath}=require('./storage.cjs');
const path=require('node:path');
const os=require('node:os');
const {createHash,randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {messageFor}=require('./messages.js');
const {confirmNative}=require('./native.cjs');
const names={claude:'Claude Code',agy:'Antigravity CLI',codex:'Codex'};
const {inspectProject,covers}=require('./project.cjs');
const levels={smart:'项目推荐',strict:'严谨',normal:'普通',broad:'宽泛'};
const digest=s=>createHash('sha256').update(s).digest('hex');
const dev=['src','app','lib','packages','test','tests','spec','docs','build','dist','coverage'];
const baseCommands=['pwd','ls','git status','git status --short','git diff --stat','git diff --name-only'];
const gitGroups=[
  {title:'Git 查询',commands:[...baseCommands.slice(2),'git diff','git diff --cached','git log -5 --oneline','git branch --show-current','git worktree list','git remote -v']},
  {title:'Git 本地修改',note:'暂存可能包含删除或敏感文件。提交可运行钩子，* 还允许附加参数。',commands:['git add -u','git add .','git add -- *','git commit -m *']},
  {title:'Git 远程同步',note:'可能联网、使用凭据或运行钩子。拉取可修改工作区，推送可发布提交。',commands:['git fetch','git pull --ff-only','git push']}
];
const actions={allow:'允许',ask:'每次询问',deny:'禁止'};
const actionOf=(modes,rule)=>modes?.[rule]??'allow';
const bash=cmd=>'Bash('+cmd+')';
function stat(file){
  try{return fs.lstatSync(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function safeFile(file){
  const s=stat(file);
  if(!s)return null;
  if(!s.isFile()||s.nlink!==1||s.size>1048576||fs.realpathSync(file)!==file||!owned(file,s))
    throw Error('配置必须是本人拥有的普通文件，且不能是链接');
  return new TextDecoder('utf8',{fatal:true}).decode(fs.readFileSync(file));
}
function validateRoot(value,home){
  if(typeof value!=='string'||!path.isAbsolute(value)||value.length>1024||/[\x00-\x1f\x7f*?(){}\[\]\\!\u202a-\u202e\u2066-\u2069]/.test(windows?value.replaceAll('\\','/'):value))throw Error('请填写不含通配符、括号或控制字符的绝对目录');
  const root=path.resolve(value);
  if(!permittedRoot(value,home))
    throw Error('请选择个人主目录下的独立项目，不能选择主目录、隐藏目录或 Library');
  if(fs.realpathSync(root)!==root||!fs.statSync(root).isDirectory())throw Error('请选择真实目录，不能使用符号链接');
  return root;
}
function codexRules(root,writes){
  const files={':minimal':'read',[root]:'read'};
  for(const dir of writes)files[dir]='write';
  const lines=['[permissions.handoff_local.filesystem]'];
  for(const [key,val] of Object.entries(files))lines.push(JSON.stringify(key)+' = '+JSON.stringify(val));
  for(const name of ['.git','.codex','.agents','.claude','.gemini','.ssh','.aws']){
    lines.push(JSON.stringify(path.join(root,name))+' = "read"');
  }
  for(const pattern of ['**/.env','**/.env.*','**/*.pem','**/*.key']){
    lines.push(JSON.stringify(path.join(root,pattern))+' = "deny"');
  }
  return [...lines,'[permissions.handoff_local.network]','enabled = false'];
}
function checkToml(text,original){
  const script='import sys,tomllib\nd=tomllib.loads(sys.stdin.read())\n'+(original?
    'assert not (set(d) & {"default_permissions","permissions","sandbox_mode","sandbox_workspace_write"})':'');
  try{execFileSync(python(),['-I','-X','utf8','-c',script],{input:text,stdio:['pipe','ignore','ignore'],timeout:2500});}
  catch{throw Error('Codex 项目已配置沙箱、TOML 无效或缺少 Python 3.11+，不覆盖原配置');}
}
function buildPolicy(agent,root,level,allowScripts,project){
  const smart=level==='smart';
  if(allowScripts&&(agent!=='claude'||level!=='broad'))throw Error('只有 Claude Code 宽泛档可预批脚本');
  const writes=level==='strict'?[]:level==='broad'?[root]:(smart?project.folders:dev).map(d=>path.join(root,d));
  for(const item of writes){
    const s=stat(item);
    if(s&&!s.isDirectory())throw Error('写入范围包含链接或非目录，请更换档位或检查 '+item);
  }
  const notes=['这是一组预授权，不会撤销原有权限。请先检查敏感文件，项目内可能包含密钥。'];
  let rules=[];
  if(agent==='claude'){
    const commands=smart&&!project.git?['pwd','ls']:[...baseCommands];
    if(level!=='strict'&&(!smart||project.git&&project.folders.length))commands.push('git diff','git diff --cached','git log -5 --oneline');
    if(allowScripts){
      if(level!=='broad')throw Error('测试与构建预批仅限宽泛档');
      commands.push('npm test','npm run lint','npm run build');
      notes.push('npm 脚本可执行项目作者定义的任意代码，包括生命周期脚本，可能联网或写入目录外。仅对可信项目勾选。');
    }
    rules=['Read(/'+claudePath(root)+'/**)',...writes.map(d=>'Edit(/'+claudePath(d)+'/**)'),...commands.map(c=>'Bash('+c+')')];
    notes.push('命令仅按文本匹配，在加载该项目配置的会话中有效，无法限定命令的实际工作路径。文件规则锚定绝对路径。');
    notes.push('项目本地配置可能被 Git 收录，请检查忽略规则。');
  }else if(agent==='agy'){
    rules=[...(writes.includes(root)?[]:['read_file('+root+')']),...writes.map(d=>'write_file('+d+')')];
    notes.push('仅修改 Antigravity CLI 的绝对路径规则，目录写入隐含读取。命令规则会跨项目，故不添加。桌面端是否加载尚未核实。');
  }else{
    rules=codexRules(root,writes);
    notes.push('Codex 使用项目级权限配置（Beta）。仅受信任项目加载，不自动信任目录。旧版沙箱、启动参数或组织策略可能覆盖它。');
    notes.push('允许沙箱内运行本地命令，关闭命令网络访问。写入范围外仍可能提示审批。常见密钥路径设为拒绝读取。');
  }
  if(level==='normal')notes.push('普通档也包含列表中尚未创建的子目录。根目录文件的修改仍可能请求审批。');
  if(level==='broad')notes.push('允许修改项目内文件，可能包括删除文件和变更配置。仅用于可信项目。');
  return {writes,notes,rules};
}
function directoryStore(home=os.homedir(),confirm=confirmNative){
  const db=ledgerPath(home,'directories');
  const revision=entry=>digest(JSON.stringify(entry));
  function recovery(){
    const cache=new Map();
    function readAllowed(agent,root,shared=false){
      const file=shared?path.join(root,'.claude/settings.json'):configFile(agent,root);
      if(!cache.has(file)){
        try{
          const allow=JSON.parse(safeFile(file)??'{}').permissions?.allow??[];
          cache.set(file,Array.isArray(allow)?allow:null);
        }catch{cache.set(file,null);}
      }
      return cache.get(file);
    }
    return require('./recovery.cjs').recoveryRows(records(),home,status,readAllowed,revision);
  }
  const records=()=>JSON.parse(safeFile(db)??'[]');
  function configFile(agent,root){
    if(!Object.hasOwn(names,agent))throw Error('未知 Agent');
    return agent==='agy'?path.join(home,'.gemini/antigravity-cli/settings.json'):
      path.join(root,agent==='claude'?'.claude/settings.local.json':'.codex/config.toml');
  }
  // A file check cannot establish that a running client has loaded it.
  function status(entry){
    const {id,agent,root,level,allowScripts,owned}=entry;
    const result={id,agent,root,level,allowScripts,excluded:entry.excluded||[],git:entry.git||[],expected:owned.length,found:0};
    if(agent==='claude'||agent==='codex'){
      result.modes=entry.modes||{};
      result.counts={allow:0,ask:0,deny:0};
      for(const rule of agent==='codex'?Object.keys(result.modes):owned)result.counts[actionOf(entry.modes,rule)]++;
    }
    if(agent==='agy'){
      result.rules=owned.map(rule=>({rule,matched:null}));
    }
    try{
      validateRoot(root,home);
      const text=safeFile(configFile(agent,root));
      if(text===null)return {...result,state:'配置缺失'};
      if(agent==='codex'){
        if(digest(text)!==entry.version)return {...result,state:'配置已变化'};
        const commands=Object.keys(result.modes);
        result.found=owned.length-commands.length;
        if(commands.length){
          const file=codex.rulePath(path.join(root,'.codex'));
          if(safeFile(file)!==codex.serialize(result.modes))return {...result,state:'命令规则已变化'};
        }
        result.found=owned.length;
      }else{
        const p=JSON.parse(text).permissions||{};
        if(['allow','deny','ask'].some(k=>k in p&&!Array.isArray(p[k])))throw Error();
        const allowed=new Set(p.allow||[]);
        if(result.rules)for(const item of result.rules)item.matched=allowed.has(item.rule);
        result.found=owned.filter(x=>p[actionOf(entry.modes,x)]?.includes(x)).length;
        if(['ask','deny'].some(k=>p[k]?.some(x=>!owned.includes(x)||actionOf(entry.modes,x)!==k)))
          return {...result,state:'需核对审批规则'};
      }
      return {...result,state:result.found===owned.length?'配置已核对':'规则有缺失'};
    }catch{return {...result,state:'无法核实目录或配置'};}
  }
  const list=()=>records().map(status);
  let busy=false;
  function plan(data,undo=false){
    const all=records();
    const prev=all.find(x=>undo?x.id===data.id:x.root===data.root&&x.agent===data.agent);
    if(undo&&!prev)throw Error('找不到原授权');
    if(undo&&data.revision!==undefined&&(data.revision!==revision(prev)||status(prev).state!=='配置已核对'))throw Error('预览已变化，请重新核对');
    const {agent,level}=undo?prev:data;
    if(!Object.hasOwn(names,agent)||!Object.hasOwn(levels,level))throw Error('请选择 Agent 和档位');
    const root=validateRoot(undo?prev.root:data.root,home);
    if(!undo&&data.root!==root)throw Error('请使用规范路径 '+root);
    const file=configFile(agent,root);
    const parent=path.dirname(file);
    if(stat(parent)&&(!stat(parent).isDirectory()||fs.realpathSync(parent)!==parent))throw Error('配置目录不是普通目录');
    const before=safeFile(file);
    if(agent==='agy'&&before===null)throw Error('未找到 Antigravity CLI 配置，请先初始化');
    const project=undo?null:inspectProject(root);
    const policy=undo?{writes:[],notes:[],rules:[]}:buildPolicy(agent,root,level,data.allowScripts===true,project);
    const choices=agent==='codex'?policy.writes:policy.rules;
    const excluded=undo?[]:data.excluded??[];
    if(!Array.isArray(excluded)||excluded.some(rule=>!choices.includes(rule)))throw Error('可选规则已变化，请重新选择方案');
    if(excluded.length){
      policy.writes=policy.writes.filter(dir=>!excluded.includes(agent==='agy'?'write_file('+dir+')':
        agent==='claude'?'Edit(/'+claudePath(dir)+'/**)':dir));
      policy.rules=agent==='codex'?codexRules(root,policy.writes):choices.filter(rule=>!excluded.includes(rule));
    }
    const groups=agent==='claude'&&!undo?gitGroups.slice(0,level==='strict'?1:gitGroups.length):[];
    const available=groups.flatMap(g=>g.commands);
    const selected=undo?[]:data.git??[];
    if(!Array.isArray(selected)||new Set(selected).size!==selected.length||selected.some(cmd=>!available.includes(cmd)))
      throw Error('Git 选项不适用于当前方案，请重新选择');
    const git=available.filter(cmd=>selected.includes(cmd)&&!choices.includes(bash(cmd)));
    const {notes,writes}=policy;
    if(git.length){
      policy.rules=[...policy.rules,...git.map(bash)];
      for(const group of groups)if(group.note&&group.commands.some(cmd=>git.includes(cmd)))notes.push(group.note);
    }
    const rules=policy.rules;
    const prior=prev?.modes||{};
    const modes=undo?{}:data.modes===undefined?(agent==='codex'?prior:{}):data.modes;
    if(!modes||typeof modes!=='object'||Array.isArray(modes))throw Error('权限模式无效');
    if(agent==='codex')codex.validate(modes,level);
    else if(Object.entries(modes).some(([rule,mode])=>
      agent!=='claude'||!rules.includes(rule)||typeof mode!=='string'||!Object.hasOwn(actions,mode)))
      throw Error('权限模式或所选规则无效');
    const same=rule=>prev?.owned.includes(rule)&&actionOf(prior,rule)===actionOf(modes,rule);
    if(agent==='claude'){
      policy.writes=writes.filter(d=>actionOf(modes,'Edit(/'+claudePath(d)+'/**)')==='allow');
      notes[0]='禁止优先于每次询问，每次询问优先于允许。移除限制后，其他规则或默认行为可能重新生效。';
    }
    const gitOptions=groups.map(g=>({...g,covered:[]}));
    let commandChange,originalLists,next,owned=[],skipped=[],remove=[],external=[],sources=[],blocked=[];
    if(agent==='codex'){
      let original=before??'';
      if(prev){
        if(digest(original)!==prev.version||!original.startsWith(prev.prefix)||!original.endsWith(prev.suffix))
          throw Error('Codex 配置另有更改，请手动核对');
        original=original.slice(prev.prefix.length,-prev.suffix.length);
      }
      checkToml(original,true);
      const prefix='default_permissions = "handoff_local"\n';
      const suffix='\n'+rules.join('\n')+'\n';
      next=undo?original:prefix+original+suffix;
      if(!undo){checkToml(next,false);owned=rules;}
      policy.prefix=prefix;policy.suffix=suffix;
      if(!undo)owned=[...owned,...Object.keys(modes)];
      remove=(prev?.owned||[]).filter(x=>!owned.includes(x)||!same(x));
      const oldRules=codex.serialize(prior),newRules=codex.serialize(modes);
      if(oldRules!==null||newRules!==null){
        const ruleFile=codex.rulePath(parent);
        if(safeFile(ruleFile)!==oldRules)throw Error('agentpass.rules 已存在、丢失或被修改，请先核对，未覆盖');
        commandChange={file:ruleFile,before:oldRules,next:newRules};
        notes.push(codex.risk);
      }
    }else{
      let config;
      try{config=JSON.parse(before??'{}');}catch{throw Error('原配置不是有效 JSON');}
      if(!config||typeof config!=='object'||Array.isArray(config))throw Error('配置格式无效');
      const p=config.permissions??={};
      if(typeof p!=='object'||Array.isArray(p)||['allow','deny','ask'].some(k=>k in p&&!Array.isArray(p[k])))throw Error('原权限格式无效');
      originalLists=prev?.originalLists??Object.keys(actions).filter(k=>Object.hasOwn(p,k)&&
        !prev?.owned.some(rule=>actionOf(prior,rule)===k));
      // Remove exactly one occurrence from its original list. Never adopt
      // unrelated user entries or silently undo a manually moved rule.
      for(const rule of prev?.owned||[]){
        const list=p[actionOf(prior,rule)],index=list?.indexOf(rule)??-1;
        if(index<0)throw Error('既有授权已被手动修改，请核对配置');
        list.splice(index,1);
      }
      if(!undo){
        if(p.ask?.length||p.deny?.length)blocked.push('目标配置含询问或拒绝规则');
        if(agent==='claude'){
          for(const [label,parent] of [['用户级',home],['项目共享',root]]){
            const location=path.join(parent,'.claude/settings.json');
            try{
              const config=safeFile(location);
              if(config===null)continue;
              const q=JSON.parse(config).permissions||{};
              if(['allow','deny','ask'].some(k=>k in q&&!Array.isArray(q[k])))throw Error();
              const allow=q.allow||[];
              external.push(...allow);
              if(q.ask?.length||q.deny?.length)blocked.push(label+'配置含询问或拒绝规则');
              sources.push({label,version:digest(config)});
            }catch{blocked.push(label+'配置无法核实');}
          }
        }
      }
      const allowed=[...(p.allow||[]),...external];
      for(const group of gitOptions)group.covered=group.commands.filter(cmd=>covers(bash(cmd),allowed));
      skipped=rules.filter(x=>actionOf(modes,x)==='allow'&&covers(x,allowed)&&!same(x));
      owned=rules.filter(x=>!skipped.includes(x));
      remove=(prev?.owned||[]).filter(x=>!owned.includes(x)||!same(x));
      for(const rule of owned)(p[actionOf(modes,rule)]??=[]).push(rule);
      for(const k of Object.keys(actions)){
        if(!p[k]?.length&&prev?.owned.some(x=>actionOf(prior,x)===k)&&!originalLists.includes(k))delete p[k];
      }
      next=JSON.stringify(config,null,2)+'\n';
    }
    const created=prev?.created??before===null;
    if(undo&&created&&(!next||(agent==='claude'&&next===JSON.stringify({permissions:{}},null,2)+'\n')))next=null;
    const added=owned.filter(x=>!same(x));
    const retained=owned.filter(same);
    const existing=[...skipped,...retained];
    const changed=undo||(!blocked.length&&!!(added.length||remove.length));
    const version=digest(JSON.stringify([root,agent,level,git,excluded,modes,before,next,all,project,sources,blocked,fs.statSync(root).ino]));
    const entry={id:prev?.id||randomUUID(),agent,root,level,allowScripts:!!data.allowScripts,excluded,git,owned,created,version:digest(next??''),prefix:policy.prefix,suffix:policy.suffix};
    if(agent==='codex')entry.modes=modes;
    if(agent==='claude'){
      entry.modes=modes;
      entry.originalLists=originalLists;
    }
    const updated=all.filter(x=>x!==prev);
    if(!undo&&owned.length)updated.push(entry);
    return {file,parent,before,next,commandChange,all,updated,view:{root,agent,level,
      commandGroups:agent==='codex'?codex.commandsFor(level):[],ruleFile:commandChange?.file,choices,gitOptions,version,changed,added,remove,skipped,existing,blocked,project,writes:policy.writes,notes,rules,file,modes,prior,previous:prev?.level}};
  }
  async function apply(data,undo=false){
    if(busy)throw Error('请先处理当前目录申请');
    busy=true;
    try{
      const {view}=plan(data,undo);
      if(!undo&&data.version!==view.version)throw Error('预览已变化，请重新核对');
      if(view.blocked.length)throw Error('请先核对已有审批规则');
      if(!view.changed)throw Error('规则已存在，无需重复授权');
      const t=key=>messageFor(data.language,key);
      const describe=rule=>rule.split(claudePath(view.root)+'/').join('./').split(view.root+path.sep).join('./').split(view.root).join('.');
      const describeAction=(rule,map)=>view.agent==='codex'&&Object.hasOwn(map,rule)?
        t(actions[map[rule]])+t(' · 命令前缀 ')+rule:(view.agent==='claude'?t(actions[actionOf(map,rule)])+' · ':'')+describe(rule);
      const relaxes=(undo&&view.agent==='codex')||view.remove.some(r=>actionOf(view.prior,r)!=='allow'&&view.modes[r]!=='deny');
      const message=[(undo?t('撤销'):data.language==='en'?'Set':'设置')+t('目录权限 · ')+names[view.agent]+' · '+t(levels[view.level]),view.root,
        t('配置文件：')+view.file,
        ...(view.agent==='codex'?[t(codex.reloadHint)]:[]),
        ...(view.ruleFile?[t('命令规则：')+view.ruleFile]:[]),
        t('新增 ')+view.added.length+t(' 项，移除本工具原有 ')+view.remove.length+t(' 项。'),
        undo?t('只移除本工具记录的规则。'):[...view.project.warnings,...view.notes].map(t).join('\n'),
        ...(relaxes?[t('将移除或减弱限制，其他允许规则或默认行为可能重新生效。')]:[]),
        t('下列路径中的 . 表示所选目录'),...view.added.map(r=>describeAction(r,view.modes)),...view.remove.map(r=>t('移除 ')+describeAction(r,view.prior))].join('\n');
      if(!await confirm(message,data.language))return {cancelled:true};
      const p=plan(data,undo);
      if(p.view.version!==view.version)throw Error('确认期间目录或配置发生变化，未写入');
      if(!stat(p.parent))fs.mkdirSync(p.parent,{mode:0o700});
      const changes=[p];
      if(p.commandChange){
        const rulesDir=path.dirname(p.commandChange.file);
        if(!stat(rulesDir))fs.mkdirSync(rulesDir,{mode:0o700});
        codex.rulePath(p.parent);
        changes.push(p.commandChange);
      }
      // Recheck each target and compensate earlier writes if a later file fails.
      if(undo&&data.revision)require('./storage.cjs').backup(home,{managed:p.all.find(r=>r.id===data.id)});
      const committed=[];
      try{
        for(const change of changes){
          if(safeFile(change.file)!==change.before)throw Error('配置已变化');
          if(change.before===change.next)continue;
          replace(change.file,change.next);
          committed.push(change);
        }
        write(db,JSON.stringify(p.updated));
      }catch(e){
        let failed=false;
        for(const change of committed.reverse()){
          try{
            if(safeFile(change.file)!==change.next)failed=true;
            else replace(change.file,change.before);
          }catch{failed=true;}
        }
        if(failed)throw Error('写入失败，部分配置无法恢复，请核对项目文件');
        throw e;
      }
      return {ok:true,...(view.agent==='codex'?{reloadHint:codex.reloadHint}:{})};
    }finally{busy=false;}
  }
  function replace(file,text){
    if(text===null)fs.unlinkSync(file);
    else write(file,text);
  }
  function write(file,text){
    const temp=file+'.tmp-'+randomUUID();
    try{fs.writeFileSync(temp,text,{flag:'wx',mode:0o600});fs.renameSync(temp,file);}
    finally{fs.rmSync(temp,{force:true});}
  }
  function compare(root){
    validateRoot(root,home);
    return Object.keys(names).map(agent=>{
      try{
        const view=plan({agent,root,level:'smart'}).view;
        if(view.blocked.length)return {agent,reason:view.blocked.join('、')};
        const exact=(rule)=>view.existing.includes(rule)||view.previous==='broad'?'已有':'建议新增';
        const fileAccess=(dir,write)=>{
          if(agent==='codex')return exact(JSON.stringify(dir)+' = "'+(write?'write':'read')+'"');
          if(agent==='agy')return exact((write?'write':'read')+'_file('+dir+')');
          return exact((write?'Edit':'Read')+'(/'+claudePath(dir)+'/**)');
        };
        const access=[fileAccess(root,false),...view.writes.map(d=>fileAccess(d,true))];
        return {agent,access,folders:view.project.folders,previous:view.previous};
      }catch{return {agent,reason:'配置无法核实或已有其他沙箱'};}
    });
  }
  async function nativeUndo(data){
    if(busy)throw Error('请先处理当前目录申请');
    busy=true;
    try{
      if(data.agent==='codex'){
        const audit=require('./audit.cjs');
        const {root,raw,next,file}=await audit.codexPlan(home,data);
        const title=data.language==='en'?'Change Codex project trust from trusted to untrusted? Project restrictions may stop loading. This does not block file access.':'将 Codex 项目信任从 trusted 改为 untrusted？项目限制可能停止加载，仍可能访问文件。';
        if(!await confirm([title,root,file].join('\n'),data.language))return {cancelled:true};
        if(audit.read(file)!==raw)throw Error('配置已变化');
        require('./storage.cjs').backup(home,{agent:'codex',root,file,trust_level:'trusted'});
        if(audit.read(file)!==raw)throw Error('配置已变化');
        write(file,next);
        if(audit.read(file)!==next)throw Error('配置已变化');
        return {ok:true};
      }
      const plan=()=>require('./audit.cjs').planNative(home,records(),data);
      const before=plan();
      const title=data.language==='en'?'Remove these user-level allows across projects? A rule backup will be saved in ~/.agentpass.':'移除以下跨项目的用户级允许规则？规则备份将保存至 ~/.agentpass。';
      if(!await confirm([title,names[data.agent],before.root,before.file,...before.rules].join('\n'),data.language))return {cancelled:true};
      const current=plan();
      if(current.raw!==before.raw)throw Error('配置已变化');
      const {file,root,rules}=current;
      const permissions=current.data.permissions;
      permissions.allow=permissions.allow.filter(r=>!rules.includes(r));
      require('./storage.cjs').backup(home,{agent:data.agent,root,file,allow:rules});
      if(require('./audit.cjs').read(file)!==before.raw)throw Error('配置已变化');
      const next=JSON.stringify(current.data,null,2)+'\n';
      write(file,next);
      if(require('./audit.cjs').read(file)!==next)throw Error('配置已变化');
      return {ok:true};
    }finally{busy=false;}
  }
  const audit=items=>require('./audit.cjs').audit(home,records(),items);
  return {validate:value=>validateRoot(value,home),list,recovery,audit,nativeUndo,preview:data=>plan(data).view,apply,compare};
}
module.exports={directoryStore,validateRoot};
