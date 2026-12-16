'use strict';
(()=>{
  const dialog=$('recoveryDialog'),list=$('recoveryList'),notice=$('recoveryNotice');
  const next=$('recoveryNext'),back=$('recoveryBack'),close=$('recoveryClose');
  const search=$('recoverySearch'),agent=$('recoveryAgent'),all=$('recoveryAll');
  const selected=new Set(),toggle=$('auditToggle'),filter=$('auditFilter');
  let audit=false;
  const query=()=>api('recovery',{audit});
  function included(item){
    if(!audit||!filter.value)return true;
    switch(filter.value){
      case 'native':return item.native;
      case 'missing':return item.location==='missing';
      case 'parent':return item.broad||item.parents.length;
      case 'unknown':return !item.last;
      default:return item.last&&Date.now()-item.last>=Number(filter.value)*86400000;
    }
  }
  function guidance(item){
    switch(item.source){
      case 'Claude App':return '在 Claude App 的文件夹选择器中核对已批准目录。';
      case 'Claude Code':return '在 Claude Code 中核对项目信任。';
      case 'Claude Project':return '在项目的 .claude/settings*.json 中核对允许规则。';
      case 'Antigravity App':return '在 Antigravity App 的 Settings → Projects 中核对。';
      case 'Codex':return item.eligible?'仅取消项目信任，项目限制可能停止加载，仍可能访问文件。':'在 ~/.codex/config.toml 中核对项目信任。';
      default:return item.eligible?'移除用户级目录允许规则，影响所有项目。':'请在客户端核对';
    }
  }
  let items=[],phase='list',warning=()=>'',generation=0;
  const locale=$('recoveryLanguage');
  const sources={'Claude Settings':'Claude 用户设置','Claude Project':'Claude 项目设置',
    'Claude App':'Claude 桌面端','Antigravity App':'Antigravity 桌面端','Antigravity CLI':'Antigravity 命令行'};
  document.addEventListener('agentpass-language',()=>{
    if(!dialog.open||!['list','review'].includes(phase))return;
    const top=list.scrollTop;
    render();
    list.scrollTop=top;
  });
  const key=item=>(item.app?'app:':'dir:')+item.id;
  const matches=item=>included(item)&&(!agent.value||agent.value===item.agent)&&item.root.toLowerCase().includes(search.value.trim().toLowerCase());
  const chosen=()=>items.filter(item=>selected.has(key(item)));
  function sync(){
    const visible=items.filter(item=>item.eligible&&matches(item));
    const count=visible.filter(item=>selected.has(key(item))).length;
    all.disabled=!visible.length;
    all.checked=!!count&&count===visible.length;
    all.indeterminate=!!count&&count<visible.length;
    $('recoverySelected').textContent=selected.size+translate(' 已选');
    next.disabled=!selected.size;
  }
  function card(item,editable){
    const row=node(editable?'label':'div','','recoveryItem');
    if(editable){
      const box=node('input','');
      box.type='checkbox';box.checked=selected.has(key(item));box.disabled=!item.eligible;
      box.onchange=()=>{if(box.checked)selected.add(key(item));else selected.delete(key(item));sync();};
      row.append(box);
    }
    const detail=node('div','');
    const title=node('div','','row');
    const provider=item.source||(item.app?'Antigravity App':userName(item.agent));
    title.append(node('b',translate(sources[provider]||provider)),node('small',item.native?translate('原生配置'):(item.app?translate('App · 项目配置'):levelNames[item.level])+' · '+item.found+'/'+item.expected));
    if(!item.eligible)title.append(node('span',translate(item.state||'请在客户端核对'),'pill inactive'));
    if(item.restricted)title.append(node('span',translate('可能解除限制'),'pill unknown'));
    if(item.location&&item.location!=='present')title.append(node('span',translate(item.location==='missing'?'目录不存在':'目录状态未知'),'pill unknown'));
    if(item.broad)title.append(node('span',translate('可能覆盖子目录'),'pill unknown'));
    detail.append(title,node('div',item.root,'recoveryPath'));
    if(audit)detail.append(node('small',item.last?translate('上次线程更新')+' · '+new Date(item.last).toLocaleDateString(language):translate('活动未知'),'auditTime'));
    if(item.native)detail.append(node('small',translate(guidance(item)),'auditHelp'));
    for(const parent of item.parents)detail.append(node('small',translate('父目录可能仍允许访问')+' · '+parent,'recoveryWarning'));
    if(item.other)detail.append(node('small',translate('另有授权或信任记录'),'recoveryWarning'));
    if(item.unknown)detail.append(node('small',translate('部分权限来源无法核实'),'recoveryWarning'));
    row.append(agentIcon(item.agent),detail);
    list.append(row);
    return detail;
  }
  function render(){
    const editing=phase==='list';
    locale.disabled=false;
    toggle.textContent=translate(audit?'仅看托管记录':'全局权限审计');
    $('auditBar').hidden=!editing;
    $('recoveryTools').hidden=!editing;back.hidden=editing;
    const view=editing?items.filter(matches):chosen();
    $('recoveryCount').textContent=view.length;
    next.textContent=translate(editing?'核对所选项':'确认回收');
    next.classList.toggle('recoveryDanger',!editing);
    notice.textContent=editing?warning():[translate('回收前在 ~/.agentpass 保存规则备份。'),translate('请逐项核对系统弹窗。取消或出错会停止后续操作，已完成的回收会保留。'),
      view.some(item=>item.restricted)?translate('回收会移除所选记录中的禁止、询问或沙箱限制，或恢复旧审批模式。请核对风险。'):''].join(' ');
    list.replaceChildren();
    for(const item of view)card(item,editing);
    if(!view.length)list.append(node('p',translate('没有可显示的授权记录'),'empty'));
    list.scrollTop=0;sync();
  }
  async function load(){
    const current=++generation;
    $('auditBar').hidden=true;
    locale.disabled=true;
    filter.hidden=!audit;
    $('recoveryIntro').hidden=audit;
    phase='loading';items=[];selected.clear();list.replaceChildren();
    $('recoveryTools').hidden=back.hidden=next.disabled=true;
    $('recoveryCount').textContent=$('recoverySelected').textContent='';
    notice.textContent=translate('正在读取配置…');
    try{
      const data=await query();
      if(current!==generation)return;
      items=data.items.sort((a,b)=>a.root.localeCompare(b.root)||a.agent.localeCompare(b.agent));
      warning=()=>[
        data.appUnavailable&&translate('无法核对全部 Antigravity App 记录，请在 App 中检查。'),
        data.errors?.length&&translate('部分来源无法读取')+' · '+data.errors.join(', '),
        audit&&!items.length&&translate('未发现记录不代表无法访问。')
      ].filter(Boolean).join(' ');
      phase='list';render();
    }catch(e){
      if(current!==generation)return;
      notice.textContent=e.message;finish();
    }
  }
  function finish(){
    phase='done';next.disabled=close.disabled=false;back.hidden=true;
    next.textContent=translate('重新核对');next.classList.remove('recoveryDanger');
  }
  async function revoke(){
    phase='running';locale.disabled=next.disabled=close.disabled=back.hidden=true;
    const queue=chosen(),completed=[];
    list.replaceChildren();
    const results=queue.map(item=>{
      const label=node('b',translate('未执行'),'recoveryResult');
      card(item,false).append(label);return label;
    });
    for(const [i,item] of queue.entries()){
      const status=results[i];
      notice.textContent=translate('正在等待系统确认')+' · '+(i+1)+' / '+queue.length;
      status.textContent=translate('等待系统确认…');status.scrollIntoView({block:'nearest'});
      try{
        const result=item.native?await api('audit-undo',{agent:item.agent,id:item.id,root:item.root,revision:item.revision}):item.app?await api('app-undo',{root:item.root,version:item.version}):
          await api('directory-undo',{id:item.id,revision:item.revision});
        if(result.cancelled){status.textContent=translate('已取消');break;}
        status.textContent=translate('结果待核实');completed.push(item);
      }catch(e){
        status.textContent=e.message===translate('已取消，未修改配置')?e.message:translate('结果待核实')+' · '+e.message;
        break;
      }
    }
    let verified=0;
    if(completed.length){
      try{
        const current=await query();
        for(const item of completed){
          if((item.native&&current.errors?.length)||current.items.some(other=>key(other)===key(item))||(item.app&&current.appUnavailable)){
            results[queue.indexOf(item)].textContent=translate('结果待核实');
          }else{verified++;results[queue.indexOf(item)].textContent=translate('已核实变更');}
        }
      }catch{
        for(const item of completed)results[queue.indexOf(item)].textContent=translate('未能核实回收后的配置，请刷新。');
      }
    }
    notice.textContent=translate('列表显示回收前的授权来源。请核实当前线程的实际访问权限。')+
      (completed.some(item=>item.agent==='codex')?' '+codexHint:'');
    $('recoverySelected').textContent=translate('已撤销')+' '+verified+' / '+queue.length;
    search.value=agent.value='';
    finish();refresh();
  }
  dialog.oncancel=e=>{if(phase==='running')e.preventDefault();};
  close.onclick=()=>dialog.close();
  toggle.onclick=()=>{audit=!audit;filter.value=search.value=agent.value='';load();};
  $('recoveryOpen').onclick=()=>{audit=false;filter.value=search.value=agent.value='';dialog.showModal();load();};
  search.oninput=filter.onchange=agent.onchange=()=>{selected.clear();render();};
  all.onchange=()=>{
    selected.clear();
    if(all.checked)for(const item of items)if(item.eligible&&matches(item))selected.add(key(item));
    render();
  };
  back.onclick=()=>{phase='list';render();};
  next.onclick=()=>{
    if(phase==='done')load();
    else if(phase==='list'){phase='review';render();}
    else if(phase==='review')revoke();
  };
})();
