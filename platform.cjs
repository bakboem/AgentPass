'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {execFile,execFileSync}=require('node:child_process');
const windows=process.platform==='win32';
const powershell=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
// A cold Windows PowerShell process can take over five seconds on shared runners.
const aclTimeoutMs=20000;
const flags=['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command'];
const prefix="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);";
function shell(script,input='',timeout=95000){
  return new Promise((resolve,reject)=>{
    const child=execFile(powershell,[...flags,prefix+script],{timeout,windowsHide:true},(err,out)=>{
      if(err)reject(Error('Windows operation failed or timed out'));
      else resolve(out.trim());
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(Buffer.from(input).toString('base64'));
  });
}
const readInput='[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))';
async function confirmWindows(message){
  const answer=await shell(`Add-Type -AssemblyName System.Windows.Forms
  $message=${readInput}
  [Windows.Forms.MessageBox]::Show($message,'AgentPass','YesNo','Warning','Button2')`,message);
  return answer==='Yes';
}
async function pickFolder(){
  return (await shell(`Add-Type -AssemblyName System.Windows.Forms
  $picker=New-Object Windows.Forms.FolderBrowserDialog
  $picker.ShowNewFolderButton=$false
  if($picker.ShowDialog() -eq 'OK'){$picker.SelectedPath}`))||null;
}
function permittedRoot(root,home,paths=path){
  const win=paths===path.win32;
  if(win&&(!/^[A-Za-z]:[\\/]/.test(root)||/[:<>"|]/.test(root.slice(2))||root.split(/[\\/]/).some(s=>/[. ]$/.test(s))))return false;
  const rel=paths.relative(home,root);
  if(!rel||paths.isAbsolute(rel))return false;
  const parts=rel.split(paths.sep);
  return !parts.some(s=>s.startsWith('.'))&&!/^(Library|AppData)$/i.test(parts[0]);
}
function claudePath(dir){
  return dir.replace(/^([a-z]):[\\/]/i,(_,drive)=>'/'+drive.toLowerCase()+'/').replaceAll('\\','/');
}
// Windows stat uid/mode do not represent NTFS ownership or privacy.
function owned(file,stat,privateFile=false){
  if(!windows)return stat.uid===process.getuid()&&(!privateFile||!(stat.mode&0o077));
  const script=`$file=${readInput}
    $acl=if([IO.Directory]::Exists($file)){[IO.Directory]::GetAccessControl($file)}else{[IO.File]::GetAccessControl($file)}
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $me=$identity.User.Value
    # Elevated tokens can create files owned by their default owner group.
    if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @($me,$identity.Owner.Value)){throw 'Unexpected file owner'}
    ${privateFile?`foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
      if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @($me,'S-1-5-18','S-1-5-32-544','S-1-3-0')){throw 'Unexpected ledger ACL'}
    }`:''}`;
  try{
    execFileSync(powershell,[...flags,prefix+script],{input:Buffer.from(file).toString('base64'),windowsHide:true,timeout:aclTimeoutMs});
    return true;
  }catch{return false;}
}
function createLedger(dir){
  if(!windows)return fs.mkdirSync(dir,{mode:0o700});
  // Specify a private DACL at creation. Never change ACLs on an existing directory.
  const script=`$dir=${readInput}
    $me=[Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl=New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner($me)
    $acl.SetAccessRuleProtection($true,$false)
    $rule=[Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
    $acl.AddAccessRule($rule)
    [void][IO.Directory]::CreateDirectory($dir,$acl)`;
  execFileSync(powershell,[...flags,prefix+script],{input:Buffer.from(dir).toString('base64'),windowsHide:true,timeout:aclTimeoutMs});
}
function python(){
  if(!windows)return 'python3';
  for(const name of ['python.exe','python3.exe']){
    for(const dir of (process.env.PATH||'').split(';')){
      if(path.isAbsolute(dir)&&fs.existsSync(path.join(dir,name)))return path.join(dir,name);
    }
  }
  throw Error('Python 3.11+ required on PATH');
}
async function windowsProcesses(){
  const raw=await shell(`$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    Get-CimInstance Win32_Process -Filter "Name='claude.exe' OR Name='codex.exe' OR Name='agy.exe' OR Name='Antigravity.exe'" | ForEach-Object {
      if($_.ExecutablePath -and (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid -eq $me){
        [PSCustomObject]@{pid=$_.ProcessId;file=$_.ExecutablePath;start=$_.CreationDate.Ticks}
      }
    } | ConvertTo-Json -Compress`,'',5000);
  return raw?[].concat(JSON.parse(raw)).flatMap(windowsCandidate):[];
}
function windowsCandidate({pid,file,start}){
  const base=path.win32.basename(file).toLowerCase();
  const agent={'claude.exe':'claude','codex.exe':'codex','agy.exe':'agy','antigravity.exe':'agy'}[base];
  if(!agent||/app-server-daemon/i.test(file))return [];
  const desktop=base==='antigravity.exe'||/\\(?:WindowsApps\\(?:OpenAI\.Codex|Claude)[^\\]*\\(?:app\\)?|(?:Claude|Codex)\\(?:app-[^\\]+\\)?)((?:Claude|Codex)\.exe)$/i.test(file);
  return [{pid,agent,kind:desktop?'桌面端':'CLI',start:String(start)}];
}
module.exports={windows,createLedger,confirmWindows,pickFolder,permittedRoot,claudePath,owned,python,windowsProcesses,windowsCandidate,shell,readInput};
