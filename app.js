'use strict';
const $=id=>document.getElementById(id);
const names={codex:'Codex',claude:'Claude Code',agy:'Antigravity'};
let rows=[],latest=0,previous='',timer;
let cliGuide,threadRoles,approvalLabels,codexHint,loadHints,levelNames,actionNames,presetNames,cliStatus;
function localizeLabels(){
  cliGuide={
  agy:[translate('在 agy 中输入 /permissions，选择 Global → Allow 对照用户配置。'),'https://antigravity.google/docs/cli/commands/permissions/'],
  claude:[translate('在 Claude Code CLI 中输入 /permissions，查看规则及来源文件。'),'https://code.claude.com/docs/en/permissions'],
  codex:[translate('在 Codex CLI 中输入 /status，查看当前审批策略和可写目录。'),'https://learn.chatgpt.com/docs/developer-commands?surface=cli']
};
  threadRoles={main:translate('主线程'),guardian:translate('自动审批助手'),subagent:translate('子线程')};
  approvalLabels={never:translate('禁止申请审批'),'on-request':translate('按需申请审批'),'on-failure':translate('失败后申请审批'),untrusted:translate('非受信命令需审批')};
  codexHint=translate('权限变更后，建议在当前项目中新建 Codex 线程，以确保新规则生效。已有线程可能仍使用旧规则。');
  loadHints={
  claude:translate('Claude Code CLI 和桌面 Code 本地会话需加载同一项目的 .claude/settings.local.json。其他工作树、云端或 SSH 会话需单独核对。'),
  codex:codexHint+translate(' 启动参数和组织策略可能影响审批。'),
  agy:translate('仅核对 Antigravity CLI 的用户配置。新 CLI 会话按绝对路径匹配，桌面 App 需单独核对。')
};
  levelNames={smart:translate('项目推荐'),strict:translate('严谨'),normal:translate('普通'),broad:translate('宽泛')};
  actionNames={allow:translate('允许'),ask:translate('每次询问'),deny:translate('禁止')};
  presetNames={review:'Request Review',auto:'Auto',turbo:'Turbo',unknown:translate('未核实'),inherit:translate('跟随全局')};
  cliStatus={online:translate('此目录已有 CLI'),missing:translate('未找到 CLI 命令'),pending:translate('等待检测到进程'),ready:translate('待运行验证')};
}
localizeLabels();
function node(tag,text,cls=''){
  const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;
}
function button(label,fn){const b=node('button',label);b.onclick=fn;return b;}
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false;clearTimeout(timer);
  timer=setTimeout(()=>$('toast').hidden=true,4000);
}
async function api(route,body={}){
  const r=await fetch('/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,language}),signal:AbortSignal.timeout(route==='recovery'?60000:route==='cli-start'?145000:['audit-undo','directory-apply','directory-undo','app-apply','app-undo','choose-folder'].includes(route)?105000:8000)});
  const data=await r.json();if(!r.ok)throw Error(translate(data));return data;
}
let scope='',projectConfig={};
const userName=agent=>agent==='agy'?'Antigravity CLI':names[agent];
async function revokeDirectory(id){
  toast(translate('请查看系统确认框。确认后才会修改配置。'));
  try{
    const result=await api('directory-undo',{id});
    toast(result.cancelled?translate('已取消，配置未修改'):translate('目录授权已撤销')+(result.reloadHint?translate('。')+translate(result.reloadHint):''));
  }catch(e){toast(e.message);}
  await refresh();
}


function threadBadge(info){
  if(info?.verified===true)return node('span',translate('当前线程已生效'),'pill ok');
  const labels={offline:translate('未检测到进程'),noCli:translate('未检测到 CLI'),noMatch:translate('未匹配到项目'),separate:translate('桌面端 · 另有 CLI 在线'),
    cli:translate('CLI 在线 · 权限待核实'),desktop:translate('桌面端 · 权限待核实'),session:translate('会话已识别 · 权限待核实')};
  const muted=['offline','noCli','noMatch'].includes(info?.state);
  return node('span',labels[info?.state]||translate('线程权限待核实'),muted?'pill inactive':'pill unknown');
}
function runtimePanel(r){
  const panel=node('details','','runtime'),summary=node('summary','');
  const sessions=r.runtime.sessions;
  summary.append(translate('运行详情'),threadBadge(r.runtime));
  panel.append(summary,node('small','PID '+r.pids.join(', ')));
  for(const s of sessions){
    const status={idle:translate('空闲'),waiting:translate('等待中'),busy:translate('忙碌'),running:translate('运行中')}[s.status];

    if(s.bridge)panel.append(node('small',s.bridge==='project'?translate('已匹配远程桥接记录 · 项目子线程'):translate('已匹配远程桥接记录')));
    const source={writer:translate('线程写入锁'),presence:translate('会话登记锁')}[s.source];
    panel.append(node('small',(threadRoles[s.threadRole]||translate('会话'))+' '+s.ref+' · PID '+s.pid+(source?' · '+source:'')+(status?' · '+status:'')));
    if(s.approvalMode)panel.append(node('small',translate('审批策略记录 · ')+s.approvalMode));
  }
  if(sessions.some(s=>s.bridge))panel.append(node('p',translate('桥接目录仅表示本地执行起点。当前操作的子项目、云端运行状态和可访问范围尚未核实。')));
  if(sessions.some(s=>s.source))panel.append(node('p',translate('仅统计进程当前打开的会话锁，任务状态和权限未核实。')));
  else if(!sessions.length)panel.append(node('p',translate('未取得会话信息，无法判断会话数量。')));
  if(r.kind!=='CLI'){
    if(sessions.length&&!sessions.some(s=>s.source))panel.append(node('p',translate('已识别会话，当前权限未核实。')));
    if(r.kind==='桌面端')panel.append(node('p',{
      agy:translate('在 App 的对话中查看审批模式，项目默认值见 Settings → Projects。'),
      claude:translate('在 App 的 Code 标签页查看当前权限模式。具体规则请核对 Claude Code 设置文件。'),
      codex:translate('同一项目共用目录规则，各线程的审批策略可能不同。自动审批助手单独计数。请在 App 中核对当前线程的权限模式。')
    }[r.agent]));

    return panel;
  }
  panel.append(node('p',translate(r.runtime.reason)));
  const [hint,url]=cliGuide[r.agent];
  const help=node('p',hint),link=node('a',translate('官方说明 ↗'));
  link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  help.append(link);panel.append(help);
  if(r.pids.length===1){
    const result=node('small','');
    const inspect=button(translate('查看启动模式'),async()=>{
      inspect.disabled=true;
      try{
        const {mode}=await api('launch-mode',{id:r.id});
        result.textContent=mode?translate('启动参数显示 ')+mode+translate('，当前模式可能已变化。'):translate('未识别到明确的启动模式。');
      }catch(e){result.textContent=e.message;}
      finally{inspect.disabled=false;}
    });
    inspect.title=translate('仅在点击时读取启动参数，只显示识别到的模式');
    panel.append(inspect,result);
  }
  return panel;
}
const vendors=['agy','claude','codex'];


function threadCounts(sessions){
  const helpers=sessions.filter(s=>s.threadRole==='guardian').length;
  return [sessions.length>helpers?(sessions.length-helpers)+translate(' 个线程'):'',helpers?helpers+translate(' 个审批助手'):''].filter(Boolean).join(' · ');
}
function directoryLinks(client){
  const list=node('div','','livePaths');
  const roots=new Map();
  for(const session of client.runtime.sessions){
    for(const root of session.roots||[]){
      if(!roots.has(root))roots.set(root,[]);
      roots.get(root).push(session.ref);
    }
  }
  if(client.root&&!roots.has(client.root))roots.set(client.root,[]);
  if(!roots.size)list.append(node('small',client.runtime.sessions.some(s=>s.directoryUnavailable)?translate('会话目录读取失败，等待重试'):translate('暂未识别目录')));
  for(const [root,refs] of roots){
    const link=button('',()=>changeScope(root));
    const name=root.split(/[\\/]/).pop();
    const bridged=client.runtime.sessions.find(s=>s.bridge&&s.roots?.includes(root));
    const source=bridged?.shellRoots?.includes(root)?translate('运行中的终端目录'):
      bridged?.appRoot===root?translate('App 会话目录'):bridged?translate('本地桥接目录'):refs.length?translate('会话目录'):translate('进程目录');
    link.title=root;
    link.setAttribute('aria-label',source+' '+root+translate('，查看项目权限'));
    link.setAttribute('aria-pressed',String(scope===root));
    const threads=client.agent==='codex'?client.runtime.sessions.filter(s=>s.roots?.includes(root)):[];
    const summary=threads.length?threadCounts(threads):client.runtime.sessions.length>1?refs.join(translate('、')):'';
    link.append(node('small',source+(summary?' · '+summary:'')),node('b',name),node('small',root,'fullPath'));
    for(const s of threads){
      if(s.threadRole==='guardian')continue;
      const line=node('small','','threadPolicy');
      line.append(node('strong',(threadRoles[s.threadRole]||translate('线程'))+' '+s.ref),
        node('span',approvalLabels[s.approvalMode]||translate('审批策略未知')));
      line.title=translate('本地审批策略记录可能延迟，无法确认由谁审批或是否弹窗');
      link.append(line);
    }
    if(threads.length)link.setAttribute('aria-label',source+' '+root+translate('，')+summary+translate('，查看项目权限'));
    list.append(link);
  }
  if(client.runtime.sessions.some(s=>s.bridge)&&!client.runtime.sessions.some(s=>s.appRoot||s.shellRoots?.length))
    list.append(node('small',translate('仅检测到本地桥接，等待 App 更新目录或启动本地终端。')));
  return list;
}
function agentIcon(agent){
  const icon=node('img','','icon');
  icon.src='/icons/'+agent+'.png';
  icon.alt='';
  icon.draggable=false;
  return icon;
}
function glyph(name){
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
  svg.setAttribute('class','glyph');svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#i-'+name);svg.append(use);return svg;
}
let expandedVendor='';
function machineStatus(all){
  const panel=$('machinePanel');
  const expanded=new Set([...panel.querySelectorAll('details[open]')].map(d=>d.dataset.id));
  panel.replaceChildren();
  if(!all.some(r=>r.agent===expandedVendor))expandedVendor='';
  panel.hidden=!expandedVendor;
  $('machine').replaceChildren(...vendors.map(agent=>{
    const group=button('',()=>{
      expandedVendor=expandedVendor===agent?'':agent;
      machineStatus(machineRows);
      $('machine').querySelector('[data-agent="'+agent+'"]').focus({preventScroll:true});
    });
    group.dataset.agent=agent;group.className='machineGroup';
    const open=expandedVendor===agent;
    group.disabled=!all.some(v=>v.agent===agent);
    group.setAttribute('aria-expanded',String(open));
    group.setAttribute('aria-controls','machinePanel');
    const title=node('span','','row');
    title.append(agentIcon(agent),node('b',names[agent]),node('span','','spacer'),glyph('arrow'));
    group.append(title);
    const states=node('span','','states');
    for(const kind of ['桌面端','CLI']){
      const clients=all.filter(v=>v.agent===agent&&v.kind===kind);
      const label=translate(kind==='桌面端'?'桌面端':'命令行');
      const status=clients.length?translate('在线'):kind==='CLI'?(cli.installed.includes(agent)?translate('已安装 · 未运行'):translate('未找到命令')):translate('未检测到');
      const field=node('span','','state');
      const value=node('span',status,clients.length?'liveDot':'absent');
      if(status===translate('已安装 · 未运行')){
        value.replaceChildren(node('span',translate('已安装 · '),'installNote'),translate('未运行'));
        value.title=status;
      }
      field.append(node('span',label),value);
      states.append(field);
      if(!open)continue;
      for(const client of clients){
        const cell=node('div','','client');
        const detail=runtimePanel(client);
        detail.dataset.id=client.id;detail.open=expanded.has(client.id);
        const sessions=client.runtime.sessions;
        const count=agent==='codex'?threadCounts(sessions):sessions.length+(agent==='claude'?translate(' 个会话'):translate(' 个候选会话'));
        cell.append(node('b',names[agent]+' · '+label+(sessions.length?' · '+count:'')),directoryLinks(client),detail);
        panel.append(cell);
      }
    }
    group.append(states);
    return group;
  }));
}
function belongsTo(r,root){
  return r.root===root||r.runtime.sessions.some(s=>s.roots?.includes(root));
}
function inProject(r){
  return !!scope&&belongsTo(r,scope);
}
function agentBox(agent,managed){
  const matching=rows.filter(r=>r.agent===agent);
  const box=node('section','','agentBox');
  box.dataset.agent=agent;
  const top=node('div','','agentTop');
  top.append(agentIcon(agent),node('b',names[agent]));
  box.append(top);
  const status=matching.length?[...new Set(matching.map(v=>translate(v.kind)))].join(' + ')+' · '+matching.length+translate(' 个进程'):
    machineRows.some(v=>v.agent===agent)?translate('本目录离线 · 其他目录或未匹配'):translate('离线');
  box.append(node('small',status,matching.length?'liveDot':'absent'));
  const entry=directoryEntries.find(e=>e.agent===agent);
  if(entry)box.append(directoryRecord(entry));
  if(agent==='agy'&&managed.length)box.append(appRecord(managed));
  if(!entry&&!(agent==='agy'&&managed.length))box.append(button(translate('管理权限'),()=>openDirectory(null,agent)));
  const local=projectConfig[agent];
  if(local?.length){
    const detail=node('details','','projectRules');
    detail.append(node('summary',translate('项目配置 · 仅查看 (')+local.length+')'));
    const list=node('div','','rules');
    for(const rule of local){
      const item=node('div','','rule'),desc=node('span','');
      desc.append(node('b',inventoryText(rule.label)),node('small',inventoryText(rule.origin)));
      item.append(desc,node('small',translate(rule.status),'status'));list.append(item);
    }
    detail.append(list);box.append(detail);
  }
  if(local===null)box.append(node('p',translate('无法核实项目配置。'),'noRules'));
  return box;
}
function render(entries,managed=[]){
  directoryEntries=entries;
  const online=new Set(rows.map(r=>r.agent));
  const visible=new Set([...online,...entries.map(e=>e.agent)]);
  if(managed.length)visible.add('agy');
  const offline=visible.size-online.size;
  $('ac').textContent=online.size+translate(' 在线')+(offline?' · '+offline+translate(' 离线'):'');
  const key=d=>d.closest('.agentBox').dataset.agent+':'+(d.dataset.id||'')+':'+d.className;
  const expanded=new Set([...document.querySelectorAll('.agentBox details[open]')].map(key));
  $('agents').replaceChildren(...vendors.filter(agent=>visible.has(agent)).map(agent=>{
    const box=agentBox(agent,managed);
    for(const d of box.querySelectorAll('details'))d.open=expanded.has(key(d));
    return box;
  }));
  if(scope&&!rows.length){
    const unresolved=vendors.filter(agent=>machineRows.some(r=>r.agent===agent&&r.runtime.sessions.some(s=>s.directoryUnavailable)));
    if(unresolved.length&&!visible.size)$('ac').textContent=translate('目录待核实');
    const note=unresolved.length?unresolved.map(a=>names[a]).join(translate('、'))+translate(' 在线，但会话目录暂时无法读取。下次刷新将自动重试。'):
      translate('未检测到匹配此目录的在线 Agent。添加 Agent 即可配置权限。');
    if(!visible.size||unresolved.length)$('agents').append(node('p',note,'empty'));
  }
}


function comparePanel(plan){
  const details=node('details','','matrix');
  details.append(node('summary',translate('对比三家 Agent 的目录读写规则')));
  details.ontoggle=async()=>{
    if(!details.open||details.childElementCount>1)return;
    const note=node('p',translate('正在读取配置…'));details.append(note);
    try{
      const results=await api('directory-compare',{root:plan.root});
      const table=node('table','');
      const header=node('tr','');
      header.append(node('th',translate('推荐范围')),...results.map(row=>node('th',row.agent==='claude'?'Claude':row.agent==='agy'?'AGY CLI':'Codex')));
      table.append(header);
      const labels=[translate('读取项目'),...plan.project.folders.map(name=>translate('写入 ')+name)];
      for(const [i,title] of labels.entries()){
        const tr=node('tr','');tr.append(node('td',title));
        for(const result of results){
          const match=JSON.stringify(result.folders)===JSON.stringify(plan.project.folders);
          const state=match?result.access?.[i]:translate('待核对');
          tr.append(node('td',translate(state)||translate('待核对'),state==='已有'?'matched':''));
        }
        table.append(tr);
      }
      note.textContent=translate('按项目推荐范围比较已识别的显式规则，不含运行时默认权限。');
      details.append(table);
      for(const r of results)if(r.reason)details.append(node('p',userName(r.agent)+' · '+translate(r.reason)));
    }catch(e){note.textContent=e.message;}
  };
  return details;
}
function showProject(out,plan){
  const p=plan.project;
  const info=node('div','','projectInfo');
  const title=node('div','','row');
  title.append(node('b',p.types.map(translate).join(' · ')||translate('未识别项目类型')));
  if(p.git)title.append(node('span','Git','badge'));
  info.append(title);
  if(p.evidence.length)info.append(node('small',translate('识别依据 · ')+p.evidence.join(translate('、'))));
  const summary=node('div','','projectTotals');
  for(const [name,n,color] of [[translate('已有'),plan.existing.length,'existing'],[translate('新增'),plan.added.length,'available'],[translate('移除'),plan.remove.length,'skipped']]){
    summary.append(node('span',name+' '+n+(plan.agent==='codex'?translate(' 行'):translate(' 条')),'total '+color));
  }
  info.append(summary);
  const ranges=plan.writes.map(dir=>dir===plan.root?translate('整个项目'):dir.slice(plan.root.length+1)).join(translate('、'));
  info.append(node('p',ranges?translate('允许写入 · ')+ranges:translate('未新增直接写入权限')));
  if(plan.agent==='claude'){
    for(const [mode,label] of Object.entries(actionNames)){
      const scope=plan.rules.filter(r=>(plan.modes[r]||'allow')===mode);
      if(scope.length)info.append(node('p',label+' · '+scope.map(r=>r.startsWith('Bash(')?r.slice(5,-1):r.split(plan.root).join('.')).join(translate('、')),'modeText '+mode));
    }
  }
  if(plan.agent==='codex'){
    for(const [mode,label] of Object.entries(actionNames)){
      const cmds=Object.keys(plan.modes).filter(cmd=>plan.modes[cmd]===mode);
      if(cmds.length)info.append(node('p',label+' · '+cmds.join(translate('、')),'modeText '+mode));
    }
    if(Object.values(plan.modes).includes('allow'))
      info.append(node('p',translate('允许的前缀及其后续参数可能在沙箱外免审批运行，包括访问项目外文件或联网。'),'warning'));
  }
  const review=p.review.filter(label=>plan.agent!=='claude'||!label.startsWith('Git '));
  if(plan.level==='smart'&&review.length)info.append(node('p',translate('未专门预批 · ')+review.map(translate).join(translate('、')),'warning'));
  if(plan.level==='smart')for(const warning of p.warnings)info.append(node('p',translate(warning),'warning'));
  else for(const warning of p.warnings.filter(x=>x.includes('敏感')))info.append(node('p',translate(warning),'warning'));
  for(const warning of plan.blocked)info.append(node('p',translate(warning)+translate('，暂不写入。'),'warning'));
  out.append(info);
  if(plan.agent==='claude'||plan.agent==='codex'){
    const relaxed=plan.remove.filter(r=>['ask','deny'].includes(plan.prior[r])&&plan.modes[r]!=='deny');
    if(relaxed.length)out.append(node('p',translate('将解除或减弱限制 · ')+relaxed.map(r=>describeMode(r)).join(translate('、')),'warning'));
    function describeMode(r){return actionNames[plan.prior[r]]+' '+r.split(plan.root).join('.');}
  }
  if(plan.previous&&plan.remove.length)out.append(node('p',translate('本次调整会移除此前「')+levelNames[plan.previous]+translate('」方案中的 ')+plan.remove.length+translate(' 项，请核对下方变更。'),'warning'));
  const details=node('details','');
  const describe=(r,map)=>plan.agent==='codex'&&Object.hasOwn(map,r)?
    actionNames[map[r]]+translate(' · 命令前缀 ')+r:(plan.agent==='claude'?actionNames[map[r]||'allow']+' · ':'')+r;
  const changes=[...plan.added.map(r=>'+ '+describe(r,plan.modes)),...plan.remove.map(r=>'− '+describe(r,plan.prior)),...plan.existing.map(r=>translate('已有 ')+describe(r,plan.modes))];
  details.append(node('summary',translate('查看完整规则与影响范围')),node('pre',changes.join('\n')||plan.rules.join('\n')));
  for(const msg of plan.notes)details.append(node('p',translate(msg)));
  if(plan.ruleFile)out.append(node('p',translate('命令规则 · ')+plan.ruleFile));
  out.append(details,comparePanel(plan),node('p',translate('写入位置 · ')+plan.file),node('p',loadHints[plan.agent],'loadHint'));
}



let ruleModes={};
function actionPicker(title,mode,change){
  const select=node('select','','actionPicker');
  select.setAttribute('aria-label',title+translate(' 权限模式'));
  if(!mode)select.add(new Option(translate('混合'),'',true,true));
  if(!mode)select.options[0].disabled=true;
  for(const [key,name] of Object.entries(actionNames))select.add(new Option(name,key));
  select.value=mode;select.dataset.mode=mode;
  select.onchange=()=>{select.dataset.mode=select.value;change(select.value);};
  return select;
}
let previewPending=false,dirPlan=null,dirSerial=0,dirTimer,directoryEntries=[],git=[],excluded=[],appView=null,appSerial=0,appBusy=false;
function clientMode(){
  return $('dirAgent').value==='agy'?$('clients').querySelector(':checked').value:'both';
}
function selectedCommands(){
  if($('dirAgent').value!=='agy'||clientMode()==='cli')return [];
  return Array.from($('appList').querySelectorAll('.groupItems input:checked:enabled'),el=>el.value);
}

function presetChange(){
  if(!appView||$('approvalMode').hidden||$('preset').disabled)return;
  const next=$('preset').value;
  if(next!==appView.preset)return next;
}
function showPreset(view){
  const value=view?.preset||'unknown';
  $('preset').value=value;
  $('preset').disabled=value==='unknown'||view?.blocked;
  $('presetSource').textContent=view?translate('全局 · ')+(view.globalPreset==='inherit'?translate('未指定'):presetNames[view.globalPreset]||translate('未核实'))+
    translate('　项目 · ')+presetNames[value]+translate('　当前对话 · 未核实'):translate('尚未取得项目配置，请在 App 的 Settings → Projects 核对。');
  $('turboAccept').checked=false;
  updateAppSelection();
}
$('preset').onchange=()=>{$('turboAccept').checked=false;updateAppSelection();};
$('turboAccept').onchange=updateAppSelection;
function updateAppSelection(){
  const count=selectedCommands().length,next=presetChange();
  const mode=$('preset').value==='inherit'?appView?.globalPreset:$('preset').value;
  $('presetHint').textContent=({review:translate('沙箱内命令通常免确认，超出沙箱时请求审批。'),auto:translate('自动评估沙箱外的命令，风险较高或不可逆的操作仍可能暂停。'),turbo:translate('高风险 · 关闭终端沙箱，命令默认免审批，文件访问不限于当前目录。')})[mode]||'';
  $('turboWarning').hidden=!(next&&mode==='turbo');
  const app=count>0||!!next;
  $('dirApply').disabled=appBusy||previewPending||(!dirPlan&&!app)||(!$('turboWarning').hidden&&!$('turboAccept').checked);
  $('dirApply').textContent=dirPlan&&app?translate('申请 CLI + App 变更'):next?(count?translate('申请模式及 ')+count+translate(' 项命令'):translate('确认调整审批模式')):count?translate('申请 App ')+count+translate(' 项'):dirPlan?(dirPlan.agent==='agy'?translate('申请 CLI 权限'):translate('申请共享权限')):translate('暂无变更');
}
function choiceGroup(list,title,note,items,changed,open=false){
  const key=title;title=translate(title);note=translate(note);
  const group=node('div','','choiceGroup'),head=node('div','','groupHead');
  group.dataset.group=key;
  const label=node('label'),all=node('input'),count=node('small');
  all.type='checkbox';all.setAttribute('aria-label',translate('全选 ')+title);
  const body=node('div','','groupItems');
  function toggle(expanded){
    body.hidden=!expanded;
    expand.textContent=expanded?translate('收起 ▴'):translate('展开 ▾');
    expand.setAttribute('aria-expanded',String(expanded));
    expand.setAttribute('aria-label',(expanded?translate('收起'):translate('展开'))+title);
  }
  const expand=button('',()=>toggle(body.hidden));
  toggle(open);
  label.append(all,node('b',title));
  head.append(label,count,expand);
  group.append(head);
  if(note)group.append(node('small',note,'groupNote'));
  group.append(body);
  const editable=items.filter(item=>!item.input.disabled);
  const fixed=items.length-editable.length;
  if(editable[0]?.picker){
    const picked=editable.filter(item=>item.input.checked);
    const modes=new Set((picked.length?picked:editable).map(item=>item.picker.value));
    const select=actionPicker(title,modes.size===1?[...modes][0]:'',mode=>{
      const checked=editable.filter(item=>item.input.checked);
      for(const item of checked.length?checked:editable){
        item.input.checked=true;item.picker.value=mode;item.picker.dataset.mode=mode;item.update();
      }
      sync();changed();
    });
    select.title=translate('应用到本组已选项。未选择时勾选整组');
    head.insertBefore(select,expand);
  }
  function sync(){
    const n=editable.filter(item=>item.input.checked).length;
    all.disabled=!editable.length;
    all.checked=n>0&&n===editable.length;
    all.indeterminate=n>0&&n<editable.length;
    count.textContent=(editable.length?n+' / '+editable.length+translate(' 已选'):translate('仅查看'))+(fixed?' · '+fixed+translate(' 锁定'):'');
  }
  for(const item of items){
    body.append(item.row);
    item.input.onchange=()=>{item.update?.();sync();changed();};
  }
  all.onchange=()=>{
    for(const item of editable){
      if(item.input.checked===all.checked)continue;
      item.input.checked=all.checked;
      item.update?.();
    }
    sync();changed();
  };
  sync();list.append(group);
}
function rulePicker(plan){
  const list=$('ruleChoices');
  const expanded=new Map([...list.querySelectorAll('.choiceGroup')].map(g=>[g.dataset.group,!g.querySelector('.groupItems').hidden]));
  list.replaceChildren();
  if(plan.agent==='claude')list.append(node('small',translate('组内模式应用于已选项，未选时会选中整组。取消勾选表示不管理该项。禁止优先于询问，询问优先于允许。'),'modeHelp'));
  function choice(rule,cmd,covered=false){
    const row=node('label'),input=node('input');
    const optional=cmd&&!plan.choices.includes(rule);
    input.type='checkbox';
    input.value=rule;
    input.checked=optional?git.includes(cmd):!excluded.includes(rule);
    const label=cmd||rule.split(plan.root).join('.');
    row.append(input,node('code',label));
    if(covered)row.append(node('small',translate('已有允许')));
    let picker;
    function update(){
      if(optional)git=input.checked?[...new Set([...git,cmd])]:git.filter(x=>x!==cmd);
      else excluded=input.checked?excluded.filter(x=>x!==rule):[...new Set([...excluded,rule])];
      if(picker)ruleModes[rule]=picker.value;
    }
    if(plan.agent!=='claude')return {row,input,update};
    const wrap=node('div','','actionRow');
    picker=actionPicker(label,ruleModes[rule]||'allow',()=>{
      input.checked=true;update();directoryPreview();
    });
    wrap.append(row,picker);
    return {row:wrap,input,picker,update};
  }
  const title=plan.agent==='codex'?translate('可写目录'):plan.agent==='agy'?translate('CLI 文件权限'):translate('文件与基础命令');
  const base=plan.choices.filter(rule=>!rule.startsWith('Bash(git ')).map(rule=>choice(rule));
  if(base.length)choiceGroup(list,title,plan.agent==='codex'?translate('保留基础沙箱限制'):'',base,directoryPreview,expanded.get(title)??true);
  else list.append(node('small',translate('当前方案仅读取项目')));
  if(plan.agent==='codex'){
    list.append(node('b',translate('命令前缀 · 可选')),
      node('small',translate('勾选后默认每次询问。组内模式应用于已选项，未选时会选中整组。前缀匹配后续所有参数。'),'modeHelp'),
      node('small',translate('允许可能在沙箱外免审批运行。「每次询问」请求审批。禁用审批时可能直接拒绝，「帮我批准」下可能自动处理。其他规则可能施加更严格的限制。'),'modeHelp'));
    for(const group of plan.commandGroups||[]){
      const items=group.commands.map(cmd=>{
        const row=node('div','','actionRow'),label=node('label'),input=node('input');
        input.type='checkbox';input.value=cmd;input.checked=Object.hasOwn(ruleModes,cmd);
        if(group.strict===false)input.dataset.strict='false';
        label.append(input,node('code',cmd));
        const picker=actionPicker(cmd,ruleModes[cmd]||'ask',()=>{
          input.checked=true;update();directoryPreview();
        });
        function update(){
          if(input.checked)ruleModes[cmd]=picker.value;
          else delete ruleModes[cmd];
        }
        row.append(label,picker);
        return {row,input,picker,update};
      });
      choiceGroup(list,group.title,group.note,items,directoryPreview,expanded.get(group.title)??group.title==='基础命令');
    }
  }
  for(const group of plan.gitOptions){
    const note=group.note||(!plan.project.git?translate('本层未发现 .git，可能是仓库子目录。请确认实际操作的仓库。'):'');
    const items=group.commands.map(cmd=>choice('Bash('+cmd+')',cmd,group.covered.includes(cmd)));
    choiceGroup(list,group.title,note,items,directoryPreview,expanded.get(group.title));
  }
}
function directoryPreview(){
  clearTimeout(dirTimer);
  const current=++dirSerial;
  const agent=$('dirAgent').value,root=$('dirPath').textContent;
  const level=$('levels').querySelector(':checked').value;
  const allowScripts=agent==='claude'&&level==='broad'&&$('scriptOK').checked;
  const spec={agent,root,level,allowScripts,excluded,git};
  const choices=$('ruleChoices');
  const selected=[...choices.querySelectorAll('.actionRow input:checked')].map(el=>el.value);
  const modesFor=rules=>Object.fromEntries(rules.filter(r=>ruleModes[r]&&ruleModes[r]!=='allow').map(r=>[r,ruleModes[r]]));
  if(agent==='claude')spec.modes=modesFor(selected);
  if(agent==='codex')spec.modes={...ruleModes};
  previewPending=clientMode()!=='app';
  dirPlan=null;updateAppSelection();
  $('scriptChoice').hidden=agent!=='claude'||level!=='broad';
  if($('scriptChoice').hidden)$('scriptOK').checked=false;
  $('directoryPolicy').hidden=!previewPending;
  const out=$('dirPreview');
  if($('directoryPolicy').hidden)return;
  out.replaceChildren(node('p',translate('正在核对目录权限…')));
  dirTimer=setTimeout(async()=>{
    try{
      let plan=await api('directory-preview',spec);
      if(current!==dirSerial)return;
      // Reconcile retained choices against the new preset's server-side list.
      if(agent==='claude'&&!choices.querySelector('.actionRow')){
        spec.modes=modesFor(plan.rules);
        if(Object.keys(spec.modes).length)plan=await api('directory-preview',spec);
        if(current!==dirSerial)return;
      }
      rulePicker(plan);
      out.replaceChildren();
      showProject(out,plan);
      if(plan.changed&&plan.rules.length)dirPlan={...spec,version:plan.version};
      if(!plan.rules.length)out.prepend(node('p',translate('未选择权限。移除全部权限请使用目录记录中的撤销。')));
      updateAppSelection();
    }catch(e){if(current===dirSerial)out.replaceChildren(node('p',e.message,'warning'));}
    finally{if(current===dirSerial){previewPending=false;updateAppSelection();}}
  },150);
}
function clientBadges(container,agent,mode,all){
  const local=rows.filter(r=>r.agent===agent);
  for(const [kind,name] of [['桌面端','App'],['CLI','CLI']]){
    if(mode!=='both'&&mode!==name.toLowerCase())continue;
    const matched=local.filter(r=>r.kind===kind);
    const running=all.some(r=>r.agent===agent&&r.kind===kind);
    const label=matched.length?translate('在线 · 权限待核实'):running?translate('在线 · 未匹配此目录'):translate('未检测到进程');
    container.append(node('span',translate(kind==='桌面端'?'桌面端':'命令行')+' '+label,matched.length?'pill unknown':'pill inactive'));
    if(kind==='桌面端'&&matched.some(r=>r.runtime.sessions.some(s=>s.bridge)))
      container.append(node('span',translate('远程桥接 · 云端权限未知'),'pill bridge'));
  }
}
let machineRows=[],claudeFolder=null;
function folderPanel(root){
  const panel=node('div','','folderPanel');
  const header=node('div','','statusPair');
  header.append(node('b',translate('Claude App 目录信任')));
  const info=root===scope?claudeFolder:null;
  const memory=info?.memory;
  const label=memory?.direct?translate('本目录有持久记录'):memory?.parent?translate('父目录有持久记录'):
    memory?translate('未见普通持久记录'):translate('持久记录未知');
  if(info?.approvalRecord)header.append(node('span',translate('本目录有桥接批准记录'),'pill bridge'));
  if(!info?.approvalRecord||memory?.direct||memory?.parent)header.append(node('span',label,'pill inactive'));
  const session=info?.session;
  header.append(node('span',session==='matched'?translate('会话记录匹配'):session==='record'?translate('有会话记录 · 归属待核实'):
    session==='none'?translate('未见会话记录'):translate('会话记录未知'),'pill '+(session==='matched'?'bridge':'inactive')));
  if(info?.chat==='record')header.append(node('span',translate('有对话记录'),'pill inactive'));
  panel.append(header);
  if(info?.approvalRecord)panel.append(node('p',translate('本机缓存中有此路径，无法确认所属账号、有效期或下次是否免审批。')));
  if(memory?.parent)panel.append(node('p',translate('父目录记录　')+memory.parent));
  if(info?.readOnly?.direct||info?.readOnly?.parent)
    panel.append(node('p',translate('只读记录　')+(info.readOnly.direct?root:info.readOnly.parent)));
  panel.append(node('p',translate('项目规则与 App 目录信任分开管理。已有记录仍可能触发确认。')));
  const guide=node('details');
  guide.append(node('summary',translate('如何在 Claude App 确认目录？')),
    node('p',translate('在 Claude App 发起本地任务。弹窗中核对完整路径，必要时点「更改」再选「新增」。仅测试请选「允许一次」。信任此目录并接受可能免询问执行命令时，才选「始终允许」。')),
    node('p',translate('返回后自动核对本地记录。AgentPass 不会更改 App 的信任设置，撤销项目规则也不会清除此记录。')));
  const copy=button(translate('复制目录路径'),async()=>{
    try{await navigator.clipboard.writeText(root);copy.textContent=translate('已复制');}
    catch{copy.textContent=translate('请手动复制上方目录路径');}
  });
  copy.type='button';
  guide.append(copy);
  panel.append(guide);
  return panel;
}
function updateTrust(container,root){
  const key=JSON.stringify([root,scope,claudeFolder]);
  if(container.dataset.key===key)return;
  const panel=folderPanel(root);
  panel.querySelector('details').open=!!container.querySelector('details[open]');
  container.replaceChildren(panel);container.dataset.key=key;
}
function renderClientStatus(){
  const trust=$('claudeTrust');
  trust.hidden=$('dirAgent').value!=='claude';
  if(!trust.hidden)updateTrust(trust,$('dirPath').textContent);
  $('clientStatus').replaceChildren();
  clientBadges($('clientStatus'),$('dirAgent').value,clientMode(),machineRows);
}
function changeClient(){
  const agent=$('dirAgent').value,mode=clientMode(),root=$('dirPath').textContent;
  const app=agent==='agy'&&mode!=='cli';
  const serial=++appSerial;
  $('clientInfo').textContent=agent!=='agy'?
    translate('两端共用一份本地项目配置，无法单独写入。')+(agent==='codex'?codexHint:translate('本地配置无法确认云端线程的权限。')):
    mode==='app'?translate('只写入 App 项目审批模式和命令配置。共用此配置的 CLI 也可能受影响。'):
    mode==='cli'?translate('只写入 CLI 的目录文件规则，保留 App 项目命令配置。'):
    translate('分别选择 CLI 文件权限与 App 项目审批设置。两端都有变更时分两次确认，取消第二次会保留第一次写入。');
  $('applyNote').textContent='';
  $('appApprovals').hidden=!app;
  $('approvalMode').hidden=!app;
  if(!appView||!app)showPreset(null);
  renderClientStatus();
  directoryPreview();
  if(!app){
    appView=null;$('appList').replaceChildren();$('appUndo').hidden=true;
    return;
  }
  if(appView)return;
  $('appNotice').textContent=translate('正在核对项目命令…');
  api('app-preview',{root}).then(view=>{
    if(serial===appSerial)showAppPolicy(view,'');
  }).catch(e=>{if(serial===appSerial)$('appNotice').textContent=e.message+translate('。可切换到「仅 CLI」。');});
}
function configureAgent(mode='both'){
  const agent=$('dirAgent').value,root=$('dirPath').textContent;
  const entry=directoryEntries.find(e=>e.root===root&&e.agent===agent);
  for(const input of $('clients').querySelectorAll('input')){
    input.disabled=agent!=='agy'&&input.value!=='both';
    input.checked=input.value===(agent==='agy'?mode:'both');
  }
  $('levels').querySelector('input[value="'+(entry?.level||'smart')+'"]').checked=true;
  $('scriptOK').checked=!!entry?.allowScripts;
  git=entry?.git||[];
  excluded=entry?.excluded||[];
  ruleModes={...entry?.modes};
  $('ruleChoices').replaceChildren();
  appView=null;$('appList').replaceChildren();$('appUndo').hidden=true;
  changeClient();
}
function openDirectory(entry,agent,mode=entry?.agent==='agy'?'cli':'both'){
  if(!scope)return;
  $('dirTitle').textContent=entry||agent?translate('管理 Agent 权限'):translate('添加 Agent');
  $('dirAgent').value=entry?.agent||agent||rows[0]?.agent||'claude';
  $('dirPath').textContent=scope;
  $('dirDialog').showModal();configureAgent(mode);
  $('dirDialog').scrollTop=0;
}
$('newDir').onclick=()=>openDirectory();
$('chooseDir').onclick=async()=>{
  $('chooseDir').disabled=true;$('newDir').disabled=true;
  try{const dir=await api('choose-folder');if(dir)changeScope(dir);}
  catch(e){toast(e.message);}
  finally{$('chooseDir').disabled=false;$('newDir').disabled=!scope||$('workspace').hidden;}
};
$('dirAgent').onchange=()=>configureAgent();
$('clients').onchange=changeClient;
for(const id of ['levels','scriptOK'])$(id).onchange=()=>{
  if(id==='levels'){
    git=[];
    if($('dirAgent').value==='codex'&&$('levels').querySelector(':checked').value==='strict'){
      for(const input of $('ruleChoices').querySelectorAll('input[data-strict="false"]'))delete ruleModes[input.value];
    }
  }
  excluded=[];$('ruleChoices').replaceChildren();directoryPreview();
};
$('dirCancel').onclick=()=>$('dirDialog').close();
$('dirDialog').oncancel=e=>{if(appBusy)e.preventDefault();};
$('dirDialog').onclose=()=>{clearTimeout(dirTimer);dirSerial++;appSerial++;dirPlan=null;appView=null;};
async function applySelection(undo){
  if(appBusy||(!undo&&previewPending)||(undo&&(!appView||clientMode()==='cli')))return;
  const plan=undo||clientMode()==='app'?null:dirPlan,selected=selectedCommands(),root=$('dirPath').textContent;
  const newPreset=undo?undefined:presetChange();
  const body={root,version:appView?.version,selected,newPreset,acceptTurbo:!!newPreset&&$('turboAccept').checked};
  if(root!==scope){$('applyNote').textContent=translate('目录已变化，请关闭后重新选择');return;}
  appBusy=true;$('dirDialog').inert=true;
  const result=[];
  try{
    if(plan){
      const response=await api('directory-apply',plan);
      if(response.cancelled)throw Error(translate('已取消，未写入'));
      result.push(plan.agent==='agy'?translate('CLI 已写入'):translate('项目配置已写入'));
    }
    if(undo||selected.length||newPreset){
      await api(undo?'app-undo':'app-apply',body);
      result.push(undo?translate('App 已撤销'):translate('App 已写入'));
    }
    $('dirDialog').close();toast(result.join(translate('，'))+translate('。')+(plan?.agent==='codex'?codexHint:translate('当前线程是否加载仍需核对。')));
  }catch(e){
    const message=[...result,e.message].join(translate('。'));
    if(result.length)configureAgent();
    $('applyNote').textContent=message;
    $('applyNote').scrollIntoView({block:'nearest'});
  }finally{
    appBusy=false;$('dirDialog').inert=false;updateAppSelection();await refresh();
  }
}
$('dirApply').onclick=()=>applySelection(false);
$('appUndo').onclick=()=>applySelection(true);
let cli={installed:[],targets:[]},initialCheck=true,verification=null,starting=false;
const startup=$('startupMode');
try{
  const mode=localStorage.getItem('agentpass.startup');
  if(['registered','all'].includes(mode))startup.value=mode;
}catch{}
$('settingsOpen').onclick=()=>$('settingsDialog').showModal();
$('settingsClose').onclick=()=>$('settingsDialog').close();
startup.onchange=()=>{
  try{localStorage.setItem('agentpass.startup',startup.value);}catch{toast(translate('当前浏览器无法保存偏好'));}
};

const cliTarget=(agent,root)=>cli.targets.find(t=>t.agent===agent&&t.root===root);

function reviewConfig(entry,time){
  const out=$('configReview');out.replaceChildren();
  if(!entry?.rules)return;
  out.append(node('b','Antigravity CLI · '+translate(entry.state)+' · '+entry.found+'/'+entry.expected),
    node('small',new Date(time).toLocaleTimeString(language)+translate(' 核对 · ~/.gemini/antigravity-cli/settings.json')),
    node('p',translate('本次预授权只涉及目录访问，没有授权终端命令，也未修改 Antigravity App 的审批模式。')));
  const list=node('div','','rules');
  for(const item of entry.rules){
    const row=node('div','','rule');
    row.append(node('span',item.rule),node('small',item.matched===null?translate('未知'):item.matched?translate('已写入'):translate('缺失'),item.matched?'pill ok':'pill unknown'));
    list.append(row);
  }
  out.append(list);
}
function verificationList(){
  const {entry,mode}=verification;
  const old=new Map([...$('verifyList').querySelectorAll('select')].map(el=>[el.dataset.agent,el.value]));
  $('verifyList').replaceChildren();
  const agents=entry?[entry.agent]:Object.keys(names);
  for(const agent of agents){
    const choices=cli.targets.filter(t=>t.agent===agent&&(entry?t.root===entry.root:mode!=='registered'||t.registered));
    if(!entry&&mode==='registered'&&!choices.length)continue;
    const card=node('div','','verifyCard');
    card.append(node('b',userName(agent)));
    const selectDir=node('select','');
    selectDir.dataset.agent=agent;selectDir.setAttribute('aria-label',userName(agent)+translate(' 验证目录'));
    selectDir.append(new Option(translate('暂不启动'),''));
    for(const t of choices){
      const option=new Option(t.root+' · '+cliStatus[t.status],t.root);
      option.disabled=t.status!=='ready';selectDir.append(option);
    }
    const ready=choices.filter(t=>t.status==='ready');
    const first=ready.find(t=>t.checked&&t.root===scope)||ready.find(t=>t.checked)||ready.find(t=>t.root===scope)||ready[0];
    if(!ready.length){
      const note=choices.length?choices.map(t=>t.root+' · '+cliStatus[t.status]).join(translate('；')):translate('没有可验证的项目目录');
      card.append(node('small',note));
    }else{
      selectDir.value=old.has(agent)?old.get(agent):first.root;
      if(selectDir.selectedOptions[0]?.disabled||selectDir.selectedIndex<0)selectDir.value='';
      selectDir.onchange=updateVerification;
      card.append(selectDir);
    }
    for(const t of choices)if(t.attempt)card.append(node('small',t.root+' · '+attemptNote(t)));
    card.append(node('small',cliGuide[agent][0]));
    $('verifyList').append(card);
  }
  if(!$('verifyList').children.length)$('verifyList').append(node('p',translate('暂无已预授权的目录。')));
  updateVerification();
}
function chosenTargets(){
  return [...$('verifyList').querySelectorAll('select')].filter(el=>el.value).map(el=>({agent:el.dataset.agent,root:el.value}));
}
function updateVerification(){
  const count=chosenTargets().length;
  $('verifyStart').hidden=!count;
  $('verifyStart').disabled=starting;
  $('verifyStart').textContent=translate('请求启动 ')+count+translate(' 个 CLI');
  $('verifyNote').textContent=count?translate('只在可信项目中启动。CLI 可能运行项目钩子，或请求登录、钥匙串和终端自动化权限。下一步需在系统弹窗中确认。'):translate('没有选中待启动的 CLI。');
}
function verify(entry=null,mode='all'){
  if(starting||$('verification').open)return;
  verification={entry,mode};$('verifyList').replaceChildren();
  $('configReview').replaceChildren();
  if(entry?.rules)$('configReview').append(node('p',translate('正在重新读取 CLI 配置…')));
  verificationList();$('verification').showModal();
  if(entry)refresh();
}
$('verifyAll').onclick=()=>{
  if(!scope)return;
  $('settingsDialog').close();
  verify(null,startup.value==='registered'?'registered':'all');
};
$('verifyCancel').onclick=()=>$('verification').close();
$('verification').onclose=()=>{verification=null;};
$('verifyStart').onclick=async()=>{
  const items=chosenTargets();
  if(starting||!items.length)return;
  starting=true;updateVerification();
  $('verifyNote').textContent=translate('等待系统确认…');
  $('verifyCancel').disabled=true;
  try{
    const data=await api('cli-start',{items});
    $('verification').close();
    toast(data.cancelled?translate('已取消启动'):data.results.map(x=>userName(x.agent)+(x.sent?translate(' 已请求打开，请在终端核对'):translate(' 未启动，请检查目录、进程或终端权限'))).join(' · '));
  }catch(e){$('verifyNote').textContent=e.message;}
  finally{starting=false;$('verifyCancel').disabled=false;$('verifyStart').disabled=false;await refresh();}
};
$('verification').oncancel=e=>{if(starting)e.preventDefault();};
function attemptNote(target){
  const attempt=target?.attempt;
  if(!attempt)return '';
  const messages={
    sent:translate('已请求打开终端，正在等待此目录的 CLI。'),
    seen:target.status==='online'?translate('已检测到此目录的 CLI。'):translate('此前检测到 CLI，当前未匹配到此目录。'),
    timeout:translate('20 秒内未匹配到此目录的 CLI。请检查终端提示，工作台会继续扫描。'),
    failed:translate('终端启动请求失败，请检查终端与系统权限。'),
    denied:translate('macOS 拒绝了对终端的自动化请求。'),
    changed:translate('启动前目录、程序或进程已变化，已跳过。')
  };
  return new Date(attempt.at).toLocaleTimeString(language)+' · '+messages[attempt.outcome];
}
function directoryRecord(entry){
  const row=node('div','','grantRecord');
  const title=node('div','');
  title.append(node('b',(entry.agent==='agy'?translate('CLI 目录权限'):translate('目录权限'))+' · '+levelNames[entry.level]),node('small',entry.root));
  const state=node('details','','entryStatus');
  const pair=node('div','','statusPair'),ok=entry.state==='配置已核对';
  const target=cliTarget(entry.agent,entry.root);
  const online=target?.status==='online';
  const result={timeout:translate('暂未检测到 CLI'),failed:translate('启动请求失败'),denied:translate('终端请求被拒绝'),changed:translate('启动已跳过'),seen:translate('CLI 已离开此目录'),sent:translate('正在检测 CLI')}[target?.attempt?.outcome];
  pair.append(node('span',ok?translate('配置已写入 · ')+entry.found+'/'+entry.expected:translate(entry.state),ok?'pill ok':'pill unknown'));
  clientBadges(pair,entry.agent,entry.agent==='agy'?'cli':'both',machineRows);
  if(!online&&result)pair.append(node('span',result,'pill unknown'));
  title.append(pair);
  if(entry.counts)title.append(node('small',(entry.agent==='codex'?translate('命令前缀 · '):'')+Object.entries(actionNames).map(([k,v])=>v+' '+entry.counts[k]).join(' · ')));
  if(entry.agent==='codex')title.append(node('small',codexHint));
  if(entry.agent==='claude'){
    const panel=folderPanel(entry.root);
    const details=panel.querySelector('details');
    details.dataset.id='trust-'+entry.id;
    title.append(panel);
  }
  const note=attemptNote(target);
  if(note)title.append(node('small',note));
  if(entry.agent==='agy')title.append(node('small',translate('仅限 CLI 目录读写 · 不含 App 终端命令审批')));
  if(online)title.append(node('small',entry.agent==='agy'?translate('会话规则需在 agy 的 /permissions 中核对。'):cliGuide[entry.agent][0]));
  else if(target?.status==='missing')title.append(node('small',translate('未在本机常用路径找到 CLI 命令。')));
  else if(!target)title.append(node('small',translate('请先核对项目目录。')));
  state.dataset.id=entry.id;
  state.append(node('summary',translate('新线程说明')),node('p',loadHints[entry.agent]));
  title.append(state);title.className='dirRecord';
  row.append(title,button(entry.agent==='agy'?translate('核对 CLI 权限'):translate('核对权限'),()=>verify(entry)),button(translate('调整'),()=>openDirectory(entry)),
    button(translate('撤销'),()=>revokeDirectory(entry.id)));
  return row;
}
function appRecord(managed){
  const row=node('div','','grantRecord'),title=node('div','','dirRecord'),pair=node('div','','statusPair');
  pair.append(node('span',translate('配置已写入 · ')+managed.length+translate(' 条'),'pill ok'));
  clientBadges(pair,'agy','app',machineRows);
  title.append(node('b',translate('App · 项目配置')),node('small',scope),pair,node('small',managed.join(translate('、'))));
  row.append(title,button(translate('管理与撤销'),()=>openDirectory(null,'agy','app')));
  return row;
}

function changeScope(value){
  expandedVendor='';
  scope=value;previous='';$('workspace').hidden=true;$('newDir').disabled=true;
  $('agents').replaceChildren();
  $('scopeInfo').textContent=translate('正在读取…');
  $('verifyAll').disabled=true;
  refresh();
}
$('projectScope').onchange=e=>changeScope(e.target.value);
let directories=[];
function renderList(){
  const term=$('searchDir').value.trim().toLowerCase();
  const matches=directories.filter(d=>d.root.toLowerCase().includes(term));
  $('dirTotal').textContent=matches.length;
  const list=$('directoryRows');
  list.replaceChildren(...matches.map(({root,registered})=>{
    const row=button('',()=>changeScope(root));row.className='directoryGrid directoryRow';
    const folder=node('span','','folderName'),path=node('span','','folderText');
    path.append(node('b',root.split(/[\\/]/).pop()),node('small',root));
    folder.append(glyph('folder'),path);folder.title=root;
    const agents=node('span','','vendorList');
    for(const agent of vendors){
      const clients=machineRows.filter(r=>r.agent===agent&&belongsTo(r,root));
      if(!clients.length)continue;
      const item=node('span','','vendorTag');
      item.append(agentIcon(agent),node('span',names[agent]));
      item.title=names[agent]+' · '+[...new Set(clients.map(c=>translate(c.kind)))].join(' + ');
      agents.append(item);
    }
    if(!agents.childElementCount)agents.append(node('small',translate('暂无在线 Agent')));
    const status=node('span','','directoryState');
    if(registered){
      status.classList.add('registered');status.append(glyph('check'),translate('已登记'));
      status.title=translate('存在目录授权记录，实际权限请进入目录核对');
    }else status.textContent=translate('未登记');
    row.append(folder,agents,status,glyph('arrow'));
    return row;
  }));
  if(!matches.length)list.append(node('p',term?translate('没有匹配的目录，请尝试其他名称或路径。'):translate('暂无项目目录，点击「选择目录」开始配置。'),'empty'));
}
$('searchDir').oninput=renderList;
$('back').onclick=()=>changeScope('');
function showScope(data){
  directories=data.scopes;
  document.querySelector('.scopeLine').hidden=!!scope;
  $('browser').hidden=!!scope;
  if(!scope)renderList();
  $('projectName').textContent=scope.split(/[\\/]/).pop();
  const selector=$('projectScope');
  const options=data.scopes.map(x=>{
    const suffix=[x.root===scope&&!x.registered&&!x.active?translate('已选择'):'',x.registered?translate('已登记'):'',x.active?x.active+translate(' 个在线进程'):''].filter(Boolean).join(' · ');
    return new Option(x.root+'  ·  '+(suffix||translate('目录规则')),x.root);
  });

  selector.replaceChildren(...options);selector.value=scope;
  selector.title=scope||translate('选择项目目录');
  $('scopeInfo').textContent=scope?translate('按会话目录或进程工作目录精确匹配。添加 Agent 只设置权限，不启动进程。'):translate('点击目录管理权限。登记状态仅反映 AgentPass 目录记录，不代表线程已加载规则。');
  $('workspace').hidden=!scope;
  $('verifyAll').disabled=!scope;
  $('verifyScope').textContent=scope?translate('手动检查范围 · ')+scope:translate('请先选择项目目录，再手动检查 CLI。');
  $('newDir').disabled=!scope||$('chooseDir').disabled;
}
async function refresh(){
  const n=++latest;
  try{
    const data=await api('state',{scope});if(n!==latest)return;
    const managed=data.scope?await api('app-preview',{root:data.scope})
      .then(view=>[...(view.presetManaged?[translate('审批模式 · ')+presetNames[view.preset]]:[]),
        ...view.items.filter(item=>item.managed).map(item=>item.cmd)]).catch(()=>[]):[];
    if(n!==latest)return;
    if(data.scope!==scope&&scope){
      toast(translate('目录不可用，请重新选择项目根目录'));
    }
    scope=data.scope;projectConfig=data.projectConfig;
    const changed=JSON.stringify(cli)!==JSON.stringify(data.cli);
    cli=data.cli;
    if(verification?.entry){
      const current=data.directories.find(x=>x.id===verification.entry.id);
      if(!current&&!starting)$('verification').close();
      else if(current)reviewConfig(current,data.time);
    }
    if(changed&&verification&&!starting)verificationList();
    claudeFolder=data.claudeFolder??null;
    machineRows=data.rows;rows=data.rows.filter(inProject);
    if($('dirDialog').open)renderClientStatus();
    $('connection').textContent=translate('本地在线');$('connection').className='online';
    $('summary').textContent=translate('每 5 秒刷新 · ')+new Date(data.time).toLocaleTimeString(language)+translate(' 更新');
    const key=JSON.stringify([cli,scope,claudeFolder,data.scopes,projectConfig,data.rows,data.directories,managed]);if(key===previous)return;
    machineStatus(data.rows);showScope(data);render(data.directories,managed);previous=key;
    if(scope&&initialCheck){
      initialCheck=false;
      if(startup.value!=='local'&&!document.querySelector('dialog[open]')&&
        cli.targets.some(t=>t.status==='ready'&&(startup.value==='all'||t.registered)))verify(null,startup.value);
    }
  }catch{
    if(n!==latest)return;
    claudeFolder=null;if($('dirDialog').open)updateTrust($('claudeTrust'),$('dirPath').textContent);
    $('machine').replaceChildren();$('machinePanel').hidden=true;
    directories=[];$('directoryRows').replaceChildren(node('p',translate('读取失败，请刷新重试。'),'empty'));
    $('newDir').disabled=true;$('verifyAll').disabled=true;$('dirTotal').textContent='—';
    previous='';rows=[];projectConfig={};render([]);
    $('agents').replaceChildren(node('p',translate('暂时无法核实，请刷新重试。')));
    if(verification?.entry)$('configReview').textContent=translate('配置读取失败，请刷新重试。');
    $('summary').textContent=translate('无法获取实时状态');$('connection').textContent=translate('扫描失败');$('connection').className='';
  }
}
function changeLanguage(value,persist=true){
  if(!['zh-CN','en'].includes(value)||language===value)return;
  language=value;
  renderLanguage();
  localizeLabels();
  $('toast').hidden=true;
  if(persist)try{localStorage.setItem('agentpass.language',language);}
  catch{toast(translate('当前浏览器无法保存偏好'));}
  previous='';
  document.dispatchEvent(new Event('agentpass-language'));
  refresh();
}
for(const control of document.querySelectorAll('select.locale')){
  control.onchange=()=>changeLanguage(control.value);
}
// Defer changes from other tabs while reviewing a system prompt.
let pendingLocale;
window.addEventListener('storage',event=>{
  if(event.key!=='agentpass.language')return;
  const value=event.newValue||'en';
  if(document.querySelector('dialog[open]')&&!($('recoveryDialog').open&&!$('recoveryLanguage').disabled))pendingLocale=value;
  else changeLanguage(value,false);
});
document.addEventListener('close',()=>{
  if(pendingLocale&&!document.querySelector('dialog[open]')){
    changeLanguage(pendingLocale,false);
    pendingLocale=null;
  }
},true);
$('refresh').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
refresh();setInterval(refresh,5000);

function showAppPolicy(view,message){
  $('appList').replaceChildren();
  appView=view;
  showPreset(view);
  const count=view.items.filter(x=>x.enabled).length;
  $('appNotice').textContent=message+(view.blocked?translate('发现询问或拒绝规则，已暂停新增，请在 App 内核对。'):
    translate('可新增 ')+count+translate(' 项。前缀会匹配后续参数，授权影响整个项目。'));
  const list=$('appList');
  list.append(node('small',view.file));
  const groups=new Map();
  for(const item of view.items){
    if(!groups.has(item.group))groups.set(item.group,{note:item.risk,items:[]});
    const row=node('label'),input=node('input');
    input.type='checkbox';input.value=item.cmd;input.disabled=!item.enabled;
    const sources=[];
    if(item.local)sources.push((item.managed?translate('本工具新增'):translate('项目'))+' · '+item.local);
    if(item.shared)sources.push(translate('全局 · ')+item.shared);
    row.append(input,node('code',item.cmd),node('small',sources.join(' / ')||(item.enabled?translate('可新增'):translate('未匹配 · 仅查看')),sources.length?'appMatched':''));
    groups.get(item.group).items.push({row,input});
  }
  for(const [title,{note,items}] of groups)choiceGroup(list,title,note,items,updateAppSelection);
  $('appUndo').hidden=!view.presetManaged&&!view.items.some(x=>x.managed);
  updateAppSelection();
}
