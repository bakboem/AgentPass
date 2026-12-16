'use strict';
const {owned,createLedger}=require('./platform.cjs');
const fs=require('node:fs');
const path=require('node:path');

function stat(file){
  try{return fs.lstatSync(file);}catch(e){if(e.code!=='ENOENT')throw e;}
}
function privatePath(file,isDir=false){
  const s=stat(file);
  if(!s)return;
  if(!(isDir?s.isDirectory():s.isFile())||fs.realpathSync(file)!==file||!owned(file,s,true))
    throw Error('AgentPass 记录路径或访问权限异常，未修改文件');
  return s;
}
function ledgerPath(home,name){
  if(!['directories','app-grants'].includes(name))throw Error('未知记录类型');
  const dir=path.join(home,'.agentpass');
  const file=path.join(dir,name+'.json');
  const legacy=path.join(home,'.agent-handoff-'+name+'.json');
  if(!privatePath(dir,true)){
    createLedger(dir);
    privatePath(dir,true);
  }
  const old=name!=='app-grants'&&privatePath(legacy),current=privatePath(file);
  if(old){
    // linkSync publishes without replacing a file. If interrupted before unlink,
    // the two names must still refer to the very same file on the next start.
    if(current&&(current.dev!==old.dev||current.ino!==old.ino))
      throw Error('新旧授权记录同时存在，已停止迁移并保留两份文件');
    if(old.nlink!==(current?2:1)||!Array.isArray(JSON.parse(fs.readFileSync(legacy,'utf8'))))
      throw Error('旧授权记录格式或链接异常，未迁移');
    if(!current)fs.linkSync(legacy,file);
    const linked=privatePath(file);
    if(linked.dev!==old.dev||linked.ino!==old.ino)throw Error('授权记录在迁移时发生变化');
    fs.unlinkSync(legacy);
  }else if(current&&current.nlink!==1)throw Error('授权记录不能是硬链接');
  return file;
}
// Save only removed permissions, never whole client files or credentials.
function backup(home,entry){
  const dir=path.join(home,'.agentpass');
  if(!privatePath(dir,true))throw Error('配置路径或文件权限异常');
  const file=path.join(dir,'revoked-'+Date.now()+'-'+require('node:crypto').randomUUID()+'.json');
  fs.writeFileSync(file,JSON.stringify({...entry,savedAt:new Date().toISOString()},null,2)+'\n',{flag:'wx',mode:0o600});
}
module.exports={ledgerPath,backup};
