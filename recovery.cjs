'use strict';
const path=require('node:path');
const {claudeFolderStatus}=require('./runtime.cjs');
const {claudePath}=require('./platform.cjs');

function ancestor(parent,child){
  const relative=path.relative(parent,child);
  return !!relative&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);
}

// These are possible remaining access paths, never proof of runtime access.
function recoveryRows(records,home,status,readAllowed,revision){
  const rows=records.map(entry=>{
    const {id,root,agent,level}=entry;
    const {state,counts,found,expected}=status(entry);
    return {id,root,agent,level,state,found,expected,revision:revision(entry),parents:[],
      restricted:agent==='codex'||!!(counts?.deny||counts?.ask),eligible:state==='配置已核对'};
  });
  for(const [index,row] of rows.entries()){
    const {agent,root}=row;
    if(!path.isAbsolute(root)||!row.eligible)continue;
    const parents=new Set();
    if(agent==='codex'){
      for(const candidate of rows){
        if(candidate.agent===agent&&candidate.eligible&&ancestor(candidate.root,root))parents.add(candidate.root);
      }
    }else{
      const dir=agent==='claude'?claudePath(root):root;
      const current=records[index];
      // Exclude precisely one copy of each rule that this undo would remove.
      const local=readAllowed(agent,root);
      if(local===null)row.unknown=true;
      const rules=[...(local||[])];
      for(const rule of current.owned){
        const i=rules.indexOf(rule);
        if(i>=0&&(!current.modes?.[rule]||current.modes[rule]==='allow'))rules.splice(i,1);
      }
      if(agent==='claude'){
        for(const parent of rows){
          if(parent.agent!==agent||!parent.eligible||!ancestor(parent.root,root))continue;
          const allowed=readAllowed(agent,parent.root);
          if(allowed)rules.push(...allowed);
          else row.unknown=true;
        }
        for(const location of [root,home]){
          const shared=readAllowed(agent,location,true);
          if(shared===null)row.unknown=true;
          else rules.push(...shared);
        }
        const trust=claudeFolderStatus(root,[],home);
        for(const item of [trust?.memory,trust?.readOnly]){
          if(item?.parent)parents.add(item.parent);
          if(item?.direct)row.other=true;
        }
        if(trust?.approvalRecord||trust?.session==='record'||trust?.chat==='record')row.other=true;
      }
      for(const rule of rules){
        if(typeof rule!=='string')continue;
        if(agent==='claude'?/^(Read|Edit)(\(\*\))?$/.test(rule):/^(read_file|write_file)\(\*\)$/.test(rule)){
          row.other=true;continue;
        }
        const match=agent==='claude'?rule.match(/^(?:Read|Edit)\(\/(\/.*)\/\*\*\)$/):
          rule.match(/^(?:read_file|write_file)\((.+)\)$/);
        if(!match||!path.isAbsolute(match[1]))continue;
        const parent=match[1];
        if(path.relative(parent,dir)==='')row.other=true;
        else if(ancestor(parent,dir))parents.add(agent==='claude'&&process.platform==='win32'?
          path.normalize(parent.replace(/^\/([a-z])\//i,'$1:/')):parent);
      }
    }
    row.parents=[...parents];
  }
  return rows;
}
module.exports={recoveryRows,ancestor};
