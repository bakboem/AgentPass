'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const port=Number(process.env.AGENTPASS_PORT||4318);
const origin='http://127.0.0.1:'+port;
const language=process.env.AGENTPASS_LANGUAGE==='zh-CN'?'zh-CN':'en';

async function running(){
  try{
    const res=await fetch(origin,{redirect:'error',signal:AbortSignal.timeout(2500)});
    if(!res.ok||!(await res.text()).includes('<title>AgentPass ·'))throw Error('Port in use by another service');
    return true;
  }catch(e){
    if(e.cause?.code==='ECONNREFUSED')return false;
    throw e;
  }
}
async function ensure(){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid AGENTPASS_PORT');
  if(await running())return;
  const cwd=path.resolve(fs.realpathSync(__dirname),'../../..');
  const server=path.join(cwd,'server.cjs');
  if(!fs.existsSync(server))throw Error('Link the skill from the AgentPass checkout or start AgentPass manually.');
  const child=spawn(process.execPath,[server],{cwd,env:{...process.env,PORT:String(port)},detached:true,windowsHide:true,stdio:'ignore'});
  let failure;
  child.on('error',e=>{failure=e;});
  child.unref();
  for(let i=0;i<40;i++){
    await delay(150);
    if(await running())return;
    if(failure||child.exitCode!==null)break;
  }
  throw failure||Error('AgentPass did not start. Run node server.cjs in the AgentPass checkout to diagnose.');
}
async function post(route,body){
  const res=await fetch(origin+'/'+route,{method:'POST',redirect:'error',signal:AbortSignal.timeout(110000),
    headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({...body,language})});
  const data=await res.json();
  if(!res.ok)throw Error(String(data));
  return data;
}
async function main(args){
  const [action,root,agent,level,version]=args;
  const counts={start:1,status:2,compare:2,preview:4,apply:5,revoke:3};
  if(counts[action]!==args.length||(root!==undefined&&!path.isAbsolute(root))||
    (agent!==undefined&&!['claude','codex','agy'].includes(agent))||
    (level!==undefined&&!['smart','strict','normal','broad'].includes(level))||
    (action==='apply'&&!/^[a-f0-9]{64}$/.test(version)))throw Error('Invalid command. See SKILL.md for syntax.');
  await ensure();
  if(action==='start')return {url:origin};
  if(action==='compare')return post('directory-compare',{root});
  const state=await post('state',{scope:root});
  if(state.scope!==root)throw Error('Project unavailable. Check the exact absolute path.');
  const directories=state.directories.filter(entry=>entry.root===root);
  if(action==='status')return {root,directories,projectConfig:state.projectConfig,
    active:state.scopes.find(s=>s.root===root)?.active};
  const prior=directories.find(entry=>entry.agent===agent);
  if(action==='revoke'){
    if(!prior)throw Error('No matching AgentPass record');
    return post('directory-undo',{id:prior.id});
  }
  const spec={root,agent,level};
  const preview=await post('directory-preview',spec);
  if(action==='preview')return preview;
  if(!preview.changed||preview.blocked.length||preview.version!==version)throw Error('No changes, blocked or stale preview. Review again.');
  if(preview.remove.length)throw Error('Existing rules would be removed. Review changes in '+origin);
  return post('directory-apply',{...spec,version});
}
if(require.main===module)main(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result,null,2)))
  .catch(e=>{console.error(e.message);process.exitCode=1;});
