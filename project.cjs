'use strict';
const fs=require('node:fs');
const path=require('node:path');

// Never load project modules or interpolate manifest contents into a permission.
function inspectProject(root){
  const entries=new Map(fs.readdirSync(root,{withFileTypes:true}).map(e=>[e.name,e]));
  const file=name=>entries.get(name)?.isFile();
  const dir=name=>entries.get(name)?.isDirectory();
  const ext=re=>[...entries].some(([name,ent])=>ent.isFile()&&re.test(name));
  const types=[],evidence=[],targets=new Set(),review=[],warnings=[];
  function detect(label,marker,folders=[]){
    types.push(label);evidence.push(marker);
    for(const folder of folders)if(dir(folder))targets.add(folder);
  }
  if(dir('Assets')&&dir('ProjectSettings')){
    detect('Unity','Assets + ProjectSettings',['Assets']);
    review.push('Unity 构建与编辑器脚本','修改 ProjectSettings 或 Packages');
  }
  if(ext(/\.uproject$/i)){detect('Unreal Engine','*.uproject',['Source','Content']);review.push('引擎构建与插件加载');}
  if(file('project.godot'))detect('Godot','project.godot',['scenes','scripts','assets']);
  if(file('package.json')){
    detect('Node.js','package.json',['src','app','lib','components','pages','public','packages']);
    const manifest=path.join(root,'package.json');
    try{
      const stat=fs.lstatSync(manifest);
      if(!stat.isFile()||stat.size>512000||stat.nlink!==1)throw Error();
      const pkg=JSON.parse(fs.readFileSync(manifest,'utf8'));
      const commands=['test','lint','build'].filter(k=>typeof pkg?.scripts?.[k]==='string');
      if(commands.length)review.push('项目脚本 · '+commands.join('、'));
    }catch{warnings.push('无法安全解析 package.json，未检查脚本。');}
    review.push('安装或更新依赖');
  }else if(ext(/\.(cjs|mjs)$/))detect('Node.js','*.cjs / *.mjs',['src','lib']);
  if(file('tsconfig.json'))detect('TypeScript','tsconfig.json',['src','app','lib']);
  if(file('pyproject.toml')||file('requirements.txt')||ext(/\.py$/)){
    detect('Python',file('pyproject.toml')?'pyproject.toml':file('requirements.txt')?'requirements.txt':'*.py',['src','app','lib']);
    review.push('运行 Python 脚本或安装依赖');
  }
  if(file('Cargo.toml'))detect('Rust','Cargo.toml',['src','examples','benches']);
  if(file('go.mod'))detect('Go','go.mod',['cmd','internal','pkg']);
  if(file('pom.xml'))detect('Maven','pom.xml',['src']);
  if(file('build.gradle')||file('build.gradle.kts'))detect('Gradle','build.gradle / .kts',['src','app']);
  if(file('Package.swift')||ext(/\.xcodeproj$/)||[...entries].some(([n,e])=>e.isDirectory()&&n.endsWith('.xcodeproj')))
    detect('Swift / Xcode',file('Package.swift')?'Package.swift':'*.xcodeproj',['Sources','Tests']);
  if(file('index.html')&&!file('package.json'))detect('静态网页','index.html',['css','js','assets']);
  if(types.length)for(const d of ['test','tests','spec','__tests__','docs'])if(dir(d))targets.add(d);
  const git=!!(dir('.git')||file('.git'));
  if(git)review.push('Git 提交、推送及远程操作');
  if(file('.mcp.json'))review.push('MCP 工具连接与账号访问');
  if(ext(/^(\.env($|\.)|id_(rsa|ed25519)$)|\.(pem|key|p12|pfx)$/i))
    warnings.push('根目录有疑似敏感文件。仅读取了文件名，目录读取权限仍可能覆盖其内容。');
  if(!types.length)warnings.push('没有识别到支持的项目类型，仅建议读取和检查。');
  if(!targets.size&&types.length)warnings.push('未找到匹配的源码子目录，不建议直接开放整个项目写入。');
  return {types,evidence,git,folders:[...targets],review,warnings};
}

// Compare known explicit rules only. Do not infer access from account or mode names.
function covers(rule,allow){
  if(allow.includes(rule))return true;
  const tool=rule.split('(')[0];
  if(allow.includes(tool+'(*)')||(['Bash','Read','Edit'].includes(tool)&&allow.includes(tool)))return true;
  if(rule.startsWith('Bash(git ')&&rule.endsWith(')')){
    const cmd=rule.slice(5,-1);
    return allow.some(value=>{
      const prefix=typeof value==='string'&&value.match(/^Bash\((git(?: [a-zA-Z0-9.-]+)*)(?: |:)\*\)$/);
      return prefix&&(cmd===prefix[1]||cmd.startsWith(prefix[1]+' '));
    });
  }
  const agy=rule.match(/^(read_file|write_file)\((\/.*)\)$/);
  const claude=rule.match(/^(Read|Edit)\(\/(\/.*)\/\*\*\)$/);
  const item=agy||claude;
  if(!item)return false;
  return allow.some(value=>{
    if(typeof value!=='string')return false;
    if(agy&&item[1]==='read_file'&&value==='write_file(*)')return true;
    const m=agy?value.match(/^(read_file|write_file)\((\/.*)\)$/):value.match(/^(Read|Edit)\(\/(\/.*)\/\*\*\)$/);
    if(!m||!(m[1]===item[1]||agy&&m[1]==='write_file'&&item[1]==='read_file'))return false;
    if(/[?*\[\]]/.test(m[2])||path.resolve(m[2])!==m[2])return false;
    return item[2]===m[2]||item[2].startsWith(m[2]+'/');
  });
}
module.exports={inspectProject,covers};
