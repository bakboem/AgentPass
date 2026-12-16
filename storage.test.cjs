'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ledgerPath}=require('./storage.cjs');
function setup(t,name='directories'){
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'agentpass-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=path.join(home,'.agentpass'),old=path.join(home,'.agent-handoff-'+name+'.json');
 fs.writeFileSync(old,'[{"id":"demo"}]\n',{mode:0o600});
 return {home,dir,old,file:path.join(dir,name+'.json')};
}
test('迁移目录记录保留原文，重复启动不重写',t=>{
 const name='directories';
 const {home,dir,old,file}=setup(t,name);
 const before=fs.readFileSync(old);
 for(let i=0;i<2;i++)assert.equal(ledgerPath(home,name),file);
 assert.deepEqual(fs.readFileSync(file),before);
 assert.equal(fs.existsSync(old),false);
 assert.equal(fs.statSync(dir).mode&0o777,0o700);
 assert.equal(fs.statSync(file).mode&0o777,0o600);
});
test('独立的新旧记录不相互覆盖',t=>{
 const {home,dir,old,file}=setup(t);
 fs.mkdirSync(dir,{mode:0o700});
 fs.writeFileSync(file,'[]',{mode:0o600});
 assert.throws(()=>ledgerPath(home,'directories'),/同时存在/);
 assert.equal(fs.readFileSync(file,'utf8'),'[]');
 assert.equal(fs.readFileSync(old,'utf8'),'[{"id":"demo"}]\n');
});
test('迁移被中断时识别同一个文件并完成迁移',t=>{
 const {home,dir,old,file}=setup(t);
 fs.mkdirSync(dir,{mode:0o700});
 fs.linkSync(old,file);
 assert.equal(ledgerPath(home,'directories'),file);
 assert.equal(fs.statSync(file).nlink,1);
 assert.equal(fs.existsSync(old),false);
});
test('拒绝迁移至链接目录，保留损坏的旧记录',t=>{
 const {home,dir,old,file}=setup(t);
 fs.symlinkSync(home,dir);
 assert.throws(()=>ledgerPath(home,'directories'));
 fs.unlinkSync(dir);
 fs.writeFileSync(old,'{');
 assert.throws(()=>ledgerPath(home,'directories'));
 assert.equal(fs.existsSync(file),false);
 assert.equal(fs.readFileSync(old,'utf8'),'{');
});

test('不迁移或读取旧的用户级转授记录',t=>{
 const {home,old,file}=setup(t,'grants');
 assert.throws(()=>ledgerPath(home,'grants'),/未知记录类型/);
 ledgerPath(home,'directories');
 assert.equal(fs.existsSync(old),true);
 assert.equal(fs.existsSync(file),false);
});
