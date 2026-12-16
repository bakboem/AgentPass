'use strict';
const path=require('node:path');
const fs=require('node:fs');

const decisions={allow:'allow',ask:'prompt',deny:'forbidden'};
// Disjoint prefixes avoid presenting a narrower choice that a broader rule shadows.
const groups=[
  {title:'基础命令',commands:['pwd','ls']},
  {title:'Git 查询',commands:['git status','git diff','git log','git branch --show-current','git worktree list','git remote -v'],
    note:'例如 git diff 同时匹配 git diff --stat 和其他参数。附加参数可能写文件或运行外部程序。'},
  {strict:false,title:'Git 本地修改',commands:['git add','git commit'],
    note:'可能暂存敏感文件、删除或修改提交，也可能执行仓库钩子。'},
  {strict:false,title:'Git 远程同步',commands:['git fetch','git pull','git push'],
    note:'可能联网、使用凭据、修改工作区或发布提交。git push 也匹配强制推送。'}
];
const prefixes=groups.flatMap(g=>g.commands);
const reloadHint='权限变更后，建议在当前项目中新建 Codex 线程，以确保新规则生效。已有线程可能仍使用旧规则。';
const risk='按命令前缀匹配，包括后续所有参数。「允许」可能在沙箱外免审批运行，不受项目读写范围和沙箱网络限制。';
function commandsFor(level){return level==='strict'?groups.filter(g=>g.strict!==false):groups;}
function validate(modes,level){
  const available=commandsFor(level).flatMap(g=>g.commands);
  for(const [cmd,mode] of Object.entries(modes)){
    if(!available.includes(cmd)||typeof mode!=='string'||!Object.hasOwn(decisions,mode))
      throw Error('Codex 命令前缀或权限模式无效');
  }
}
function serialize(modes){
  const selected=prefixes.filter(cmd=>Object.hasOwn(modes,cmd));
  if(!selected.length)return null;
  return '# Managed by AgentPass\n'+selected.map(cmd=>
    'prefix_rule(pattern='+JSON.stringify(cmd.split(' '))+', decision="'+decisions[modes[cmd]]+'", justification="AgentPass: '+cmd+'")\n'
  ).join('');
}
function rulePath(parent){
  const dir=path.join(parent,'rules');
  try{
    const stat=fs.lstatSync(dir);
    if(!stat.isDirectory()||fs.realpathSync(dir)!==dir)throw Error('Codex 规则目录必须是真实目录');
  }catch(e){if(e.code!=='ENOENT')throw e;}
  return path.join(dir,'agentpass.rules');
}
module.exports={commandsFor,validate,serialize,rulePath,reloadHint,risk};
