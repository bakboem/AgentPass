'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {cliManager,locate}=require('./cli.cjs');
function fixture(t,base=os.tmpdir()){
  const home=fs.realpathSync(fs.mkdtempSync(path.join(base,'agentpass-cli-')));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,"project's files"),bin=path.join(home,'bin');
  fs.mkdirSync(root);fs.mkdirSync(bin);
  for(const agent of ['agy','codex'])fs.writeFileSync(path.join(bin,agent),'fake binary',{mode:0o700});
  const entries=[{agent:'agy',root,state:'配置已核对'}];
  const rows=[{agent:'agy',root,kind:'桌面端'}],prompts=[],opened=[];
  let time=0;
  const opts={scan:async()=>rows,home,find:()=>locate(home,bin),directories:{list:()=>entries},
    confirm:async msg=>{prompts.push(msg);return true;},open:async job=>opened.push(job),now:()=>time};
  return {root,home,bin,entries,rows,prompts,opened,opts,expire:()=>time+=21000};
}
test('刷新只核对文件和在线状态，不打开 CLI 或弹窗',t=>{
  const {opts,rows,entries,opened,prompts}=fixture(t),manager=cliManager(opts);
  const state=manager.inspect(rows,entries);
  assert.equal(state.targets.find(x=>x.agent==='agy').status,'ready');
  assert.equal(state.targets.find(x=>x.agent==='agy').registered,true);
  assert.equal(JSON.stringify(state).includes('identity'),false);
  assert.deepEqual([opened,prompts],[[],[]]);
});
test('取消、未登记目录和伪造程序不会启动任何 CLI',async t=>{
  const {opts,root,home,opened}=fixture(t);
  const manager=cliManager({...opts,confirm:async()=>false});
  assert.deepEqual(await manager.start([{agent:'agy',root}]),{cancelled:true});
  await assert.rejects(manager.start([{agent:'agy',root:home}]));
  await assert.rejects(manager.start([{agent:'shell',root}]));
  const item={agent:'agy',root};
  await assert.rejects(manager.start([item,item]));
  assert.equal(opened.length,0);
});
test('多厂商一次确认，忽略前端传入的命令，去重并识别新进程',async t=>{
  const {opts,root,bin,opened,rows,entries,prompts,expire}=fixture(t),manager=cliManager(opts);
  const items=['agy','codex'].map(agent=>({root,agent,bin:'fake',args:['fake']}));
  const result=await manager.start(items);
  assert.equal(result.results.filter(x=>x.sent).length,2);
  assert.equal(prompts.length,1);
  assert.equal(opened[0].bin,path.join(bin,'agy'));assert.equal(opened[0].args,undefined);
  assert.equal(manager.inspect(rows,entries).targets[0].status,'pending');
  await assert.rejects(manager.start(items));
  expire();
  assert.equal(manager.inspect(rows,entries).targets[0].status,'ready');
  rows.push({agent:'agy',kind:'CLI',root});
  assert.equal(manager.inspect(rows,entries).targets[0].status,'online');
  await assert.rejects(manager.start(items));
  assert.equal(prompts.length,1);
});
test('确认期间可执行文件或目录变化后放弃启动',async t=>{
  const {opts,root,bin,opened}=fixture(t);
  for(const change of [()=>fs.appendFileSync(path.join(bin,'agy'),'changed'),()=>fs.renameSync(root,root+'2')]){
    const manager=cliManager({...opts,confirm:async()=>{change();return true;}});
    assert.equal((await manager.start([{agent:'agy',root}])).results[0].sent,false);
  }
  assert.equal(opened.length,0);
});
test('macOS 实际读取中文工作目录，并关联同目录 CLI，避免重复启动',{skip:process.platform!=='darwin'},async t=>{
  const {opts,home}=fixture(t,'/private/tmp');
  const root=path.join(home,'封面 测试');
  fs.mkdirSync(root);
  const child=require('node:child_process').spawn(process.execPath,['-e','setTimeout(()=>{},10000)'],{cwd:root,stdio:'ignore'});
  t.after(()=>child.kill());
  await require('node:events').once(child,'spawn');
  const {snapshot,workingDirectories}=require('./discovery.cjs');
  const processes=[{pid:child.pid,agent:'agy',kind:'CLI',start:'test'}];
  const rows=snapshot(processes,await workingDirectories(processes),home);
  assert.equal(rows[0].root,root);
  const manager=cliManager({...opts,scan:async()=>rows});
  const target=manager.inspect(rows,[{agent:'agy',root}]).targets.find(t=>t.agent==='agy');
  assert.equal(target.status,'online');
  await assert.rejects(manager.start([{agent:'agy',root}]),/已变化/);
});
test('超时后保留检测结果，后续上线与退出同步更新',async t=>{
 const {opts,root,entries,rows,expire}=fixture(t);
 const manager=cliManager(opts),state=()=>manager.inspect(rows,entries).targets[0];
 await manager.start([{agent:'agy',root}]);
 assert.equal(state().attempt.outcome,'sent');
 expire();
 assert.equal(state().attempt.outcome,'timeout');
 rows.push({agent:'agy',kind:'CLI',root});
 assert.equal(state().status,'online');
 assert.equal(state().attempt.outcome,'seen');
 rows.pop();
 assert.equal(state().status,'ready');
 assert.equal(state().attempt.outcome,'seen');
});
test('拒绝终端自动化后保留原因，不泄露原始错误',async t=>{
 const {opts,root,entries,rows}=fixture(t);
 const manager=cliManager({...opts,open:async()=>{throw {stderr:'hidden-diagnostic -1743'};}});
 await manager.start([{agent:'agy',root}]);
 const state=manager.inspect(rows,entries);
 assert.equal(state.targets[0].attempt.outcome,'denied');
 assert.doesNotMatch(JSON.stringify(state),/hidden-diagnostic/);
});
