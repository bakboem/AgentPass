'use strict';
const {execFile}=require('node:child_process');
const path=require('node:path');

function inventory(rows){
  return new Promise(resolve=>{
    if(!rows.length)return resolve({});
    const child=execFile('python3',['-I',path.join(__dirname,'inventory.py')],
      {timeout:2500,maxBuffer:2*1024*1024,env:{PATH:process.env.PATH,HOME:process.env.HOME}},
      (err,out)=>{
        if(err)return resolve({});
        try{resolve(JSON.parse(out));}catch{resolve({});}
      });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(rows));
  });
}

module.exports={inventory};
