'use strict';
const {windows,confirmWindows}=require('./platform.cjs');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');

async function confirmNative(message,language){
  if(windows)return confirmWindows(message);
  // No request data is interpolated into AppleScript. Only a local Yes can commit.
  const script='on run argv\nset answer to display dialog (item 1 of argv) with title "AgentPass · 权限管理" buttons {"取消", "Yes"} default button "取消" cancel button "取消" with icon caution giving up after 90\nreturn button returned of answer\nend run';
  try{
    const dialog=language==='en'?script.replaceAll('取消','Cancel').replace('权限管理','Permissions'):script;
    const result=await promisify(execFile)('/usr/bin/osascript',['-e',dialog,'--',message],{timeout:95000});
    return result.stdout.trim()==='Yes';
  }catch(e){
    if(e.stderr?.includes('-128'))return false;
    throw Error('无法打开系统确认窗口，未修改设置');
  }
}
module.exports={confirmNative};
