'use strict';
(()=>{
  const dialog=$('recoveryDialog'),list=$('recoveryList'),notice=$('recoveryNotice');
  const next=$('recoveryNext'),back=$('recoveryBack'),close=$('recoveryClose');
  const search=$('recoverySearch'),agent=$('recoveryAgent'),all=$('recoveryAll');
  const selected=new Set();
  let items=[],phase='list',warning='',generation=0;
  const key=item=>(item.app?'app:':'dir:')+item.id;
  const matches=item=>(!agent.value||agent.value===item.agent)&&item.root.toLowerCase().includes(search.value.trim().toLowerCase());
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
    const provider=item.app?'Antigravity App':userName(item.agent);
    title.append(node('b',provider),node('small',(item.app?translate('App · 项目配置'):levelNames[item.level])+' · '+item.found+'/'+item.expected));
    if(!item.eligible)title.append(node('span',translate(item.state),'pill inactive'));
    if(item.restricted)title.append(node('span',translate('可能解除限制'),'pill unknown'));
    detail.append(title,node('div',item.root,'recoveryPath'));
    for(const parent of item.parents)detail.append(node('small',translate('父目录可能仍允许访问')+' · '+parent,'recoveryWarning'));
    if(item.other)detail.append(node('small',translate('另有授权或信任记录'),'recoveryWarning'));
    if(item.unknown)detail.append(node('small',translate('部分权限来源无法核实'),'recoveryWarning'));
    row.append(agentIcon(item.agent),detail);
    list.append(row);
    return detail;
  }
  function render(){
    const editing=phase==='list';
    $('recoveryTools').hidden=!editing;back.hidden=editing;
    const view=editing?items.filter(matches):chosen();
    $('recoveryCount').textContent=view.length;
    next.textContent=translate(editing?'核对所选项':'确认回收');
    next.classList.toggle('recoveryDanger',!editing);
    notice.textContent=editing?warning:[translate('请逐项核对系统弹窗。取消或出错会停止后续操作，已完成的回收会保留。'),
      view.some(item=>item.restricted)?translate('回收会移除所选记录中的禁止、询问或沙箱限制，或恢复旧审批模式。请核对风险。'):''].join(' ');
    list.replaceChildren();
    for(const item of view)card(item,editing);
    if(!view.length)list.append(node('p',translate('没有可显示的授权记录'),'empty'));
    list.scrollTop=0;sync();
  }
  async function load(){
    const current=++generation;
    phase='loading';items=[];selected.clear();list.replaceChildren();
    $('recoveryTools').hidden=back.hidden=next.disabled=true;
    $('recoveryCount').textContent=$('recoverySelected').textContent='';
    notice.textContent=translate('正在读取配置…');
    try{
      const data=await api('recovery');
      if(current!==generation)return;
      items=data.items.sort((a,b)=>a.root.localeCompare(b.root)||a.agent.localeCompare(b.agent));
      warning=data.appUnavailable?translate('无法核对全部 Antigravity App 记录，请在 App 中检查。'):'';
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
    phase='running';next.disabled=close.disabled=back.hidden=true;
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
        const result=item.app?await api('app-undo',{root:item.root,version:item.version}):
          await api('directory-undo',{id:item.id,revision:item.revision});
        if(result.cancelled){status.textContent=translate('已取消');break;}
        status.textContent=translate('已撤销本工具的规则');completed.push(item);
      }catch(e){
        status.textContent=e.message===translate('已取消，未修改配置')?e.message:translate('结果待核实')+' · '+e.message;
        break;
      }
    }
    let verified=0;
    if(completed.length){
      try{
        const current=await api('recovery');
        for(const item of completed){
          if(current.items.some(other=>key(other)===key(item))||(item.app&&current.appUnavailable)){
            results[queue.indexOf(item)].textContent=translate('结果待核实');
          }else verified++;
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
  $('recoveryOpen').onclick=()=>{search.value=agent.value='';dialog.showModal();load();};
  search.oninput=agent.onchange=()=>{selected.clear();render();};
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
