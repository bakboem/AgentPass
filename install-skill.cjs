'use strict';
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');

function install(home=os.homedir()){
  const source=fs.realpathSync(path.join(__dirname,'skills','agentpass'));
  const targets=['.agents','.claude'].map(dir=>path.join(home,dir,'skills','agentpass'));
  // Check both locations before creating either link. Never replace an existing skill.
  const missing=targets.filter(target=>{
    if(!fs.lstatSync(target,{throwIfNoEntry:false}))return true;
    if(fs.realpathSync(target)!==source)throw Error('Another AgentPass skill exists at '+target);
    return false;
  });
  for(const target of missing){
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.symlinkSync(source,target,process.platform==='win32'?'junction':'dir');
  }
  return targets;
}
if(require.main===module)console.log(install().join('\n'));
module.exports={install};
