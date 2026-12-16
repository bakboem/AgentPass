'use strict';
const {windows,pickFolder}=require('./platform.cjs');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {discover}=require('./discovery.cjs');
const {liveSessions}=require('./live-sessions.cjs');
const {claudeFolderStatus,sessionInfo,checkLaunch,cardScope}=require('./runtime.cjs');
const {inventory}=require('./permissions.cjs');

const {directoryStore}=require('./directory.cjs');
const {promisify}=require('node:util');
const run=promisify(require('node:child_process').execFile);
function createServer(scan=discover,now=Date.now,directories=directoryStore(),app=require('./app-policy.cjs').appPolicy()){
  const cli=require('./cli.cjs').cliManager({scan,directories});
  let choosing=false;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    const host='127.0.0.1:'+server.address().port;
    function send(data,status=200){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    if(req.headers.host!==host)return send('拒绝访问',403);
    const files={'/':'index.html','/assets/agentpass.svg':'assets/agentpass-shield.svg','/assets/agentpass-shield.svg':'assets/agentpass-shield.svg','/messages.js':'messages.js','/i18n.js':'i18n.js','/app.js':'app.js','/recovery.js':'recovery.js','/style.css':'style.css',
      '/icons/agy.png':'icons/agy.png','/icons/claude.png':'icons/claude.png','/icons/codex.png':'icons/codex.png'};
    if(req.method==='GET'&&Object.hasOwn(files,req.url)){
      const f=files[req.url];
      if(f.endsWith('.png')&&!fs.existsSync(path.join(__dirname,f))){
        const [color,label]={'icons/agy.png':['#2563eb','A'],'icons/claude.png':['#bf542c','C'],'icons/codex.png':['#293253','&gt;_']}[f];
        res.setHeader('Content-Type','image/svg+xml');
        return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect x="2" y="2" width="36" height="36" rx="10" fill="${color}"/><text x="20" y="27" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="20" fill="white">${label}</text></svg>`);
      }
      res.setHeader('Content-Type',f.endsWith('.svg')?'image/svg+xml':f.endsWith('.png')?'image/png':({'html':'text/html','js':'text/javascript','css':'text/css'})[f.split('.')[1]]+'; charset=utf-8');
      return res.end(fs.readFileSync(path.join(__dirname,f)));
    }
    if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send('拒绝访问',403);
    if(!['/audit-undo','/recovery','/app-preview','/app-apply','/app-undo','/cli-start','/state','/launch-mode','/directory-preview','/directory-compare','/directory-apply','/directory-undo','/choose-folder'].includes(req.url))return send('未知请求',404);
    try{
      let raw='';
      req.setEncoding('utf8');
      for await(const chunk of req){raw+=chunk;if(raw.length>800000)throw Error('请求过大');}
      const data=JSON.parse(raw);
      if(req.url==='/audit-undo')return send(await directories.nativeUndo(data));
      if(req.url==='/recovery'){
        const items=directories.recovery();
        let appUnavailable=false;
        try{
          items.push(...app.recovery(()=>{appUnavailable=true;}));
        }catch{appUnavailable=true;}
        const report=data.audit===true?await directories.audit(items):{items};
        return send({...report,appUnavailable});
      }
      if(req.url.startsWith('/app-'))return send(await app[req.url.slice(5)](data));
      if(req.url==='/cli-start')return send(await cli.start(data.items,data.language));
      if(req.url==='/choose-folder'){
        if(choosing)throw Error('请先完成目录选择');
        choosing=true;
        try{
          if(windows)return send(await pickFolder());
          const pick=await run('/usr/bin/osascript',['-e',data.language==='en'?'POSIX path of (choose folder with prompt "Choose a project folder. This does not grant access.")':'POSIX path of (choose folder with prompt "选择项目目录，不会自动授权")'],{timeout:90000});
          return send(pick.stdout.replace(/\n$/,'').replace(/\/$/,''));
        }catch(e){if(e.stderr?.includes('-128'))return send(null);throw Error('请手动输入项目路径');}
        finally{choosing=false;}
      }
      if(req.url==='/directory-compare')return send(directories.compare(data.root));
      if(req.url==='/directory-preview')return send(directories.preview(data));
      if(req.url==='/directory-apply'||req.url==='/directory-undo')return send(await directories.apply(data,req.url==='/directory-undo'));
      const rows=await scan();
      const find=id=>rows.find(r=>r.id===id);
      if(req.url==='/launch-mode'){
        if(windows)return send({mode:null});
        const r=find(data.id);
        if(!r)throw Error('进程已变化，请刷新');
        return send(await checkLaunch(r));
      }
      if(req.url==='/state'){
        const runtimes=new Map(rows.map(row=>[row.id,sessionInfo(row)]));
        if(scan===discover&&!windows){
          const live=await liveSessions(rows,runtimes);
          for(const [id,sessions] of live)runtimes.get(id).sessions=sessions;
        }
        const sessionRoots=r=>runtimes.get(r.id).sessions.flatMap(s=>s.roots||[]);
        const belongs=(r,root)=>r.root===root||sessionRoots(r).includes(root);
        const records=directories.list();
        const roots=[...new Set([...records.map(x=>x.root),...rows.map(x=>x.root),...rows.flatMap(sessionRoots)]
          .filter(x=>typeof x==='string'&&path.isAbsolute(x)))];
        if(data.scope&&!roots.includes(data.scope)){
          try{if(directories.validate(data.scope)===data.scope)roots.push(data.scope);}catch{}
        }
        const scopes=roots.map(root=>({root,active:rows.filter(r=>belongs(r,root)).length,
          registered:records.some(x=>x.root===root)}));
        const scope=roots.includes(data.scope)?data.scope:'';
        // Only inspect a selected project that came from a live process, session or verified registration.
        const project=roots.includes(scope)&&(rows.some(r=>belongs(r,scope))||
          records.some(x=>x.root===scope&&x.state==='配置已核对'));
        const requests=project?['claude','codex'].map(agent=>({agent,root:scope,id:'project-'+agent})):[];
        const reports=await inventory(requests);
        const projectConfig=Object.fromEntries(requests.map(q=>[q.agent,reports[q.id]??null]));
        const agents=rows.map(r=>{
          const {starts,...publicRow}=r;
          const runtime=runtimes.get(r.id);
          return {...publicRow,runtime};
        });
        for(const row of agents)Object.assign(row.runtime,cardScope(row,agents));
        const claudeFolder=scan===discover&&!windows&&scope?claudeFolderStatus(scope,agents):null;
        const directoriesInScope=records.filter(entry=>entry.root===scope);
        const cliState=cli.inspect(rows,records);
        cliState.targets=cliState.targets.filter(target=>target.root===scope);
        return send({cli:cliState,scope,claudeFolder,scopes,projectConfig,rows:agents,
          directories:directoriesInScope,time:now()});
      }
    }catch(e){return send(e.code?'读取失败，请检查目录、文件和系统权限':e.message,400);}
  });
  return server;
}
module.exports={createServer};
if(require.main===module){
  const server=createServer();
  server.listen(Number(process.env.PORT||4318),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port));
}
