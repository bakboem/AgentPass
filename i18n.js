'use strict';
let language='en';
try { if(localStorage.getItem('agentpass.language')==='zh-CN')language='zh-CN'; } catch {}
function translate(key){
  if(language!=='en'||!key)return key;
  if(Object.hasOwn(english,key))return english[key];
  const count=key.match(/^识别到 (\d+) 个候选会话，但没有逐条权限结果。$/);
  if(count)return 'Candidate sessions: '+count[1]+'. Permissions unverified.';
  for(const prefix of ['项目脚本 · ','请使用规范路径 ','用户级','项目共享']){
    if(key.startsWith(prefix))return english[prefix]+translate(key.slice(prefix.length));
  }
  return key;
}
function inventoryText(text){
  return text.split(/( · | \/ )/).map(translate).join('');
}

// Capture only static HTML, before any project data arrives.
const staticLabels=[];
const walker=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
while(walker.nextNode()){
  const node=walker.currentNode,original=node.data,key=original.trim();
  if(Object.hasOwn(english,key))staticLabels.push(()=>node.data=original.replace(key,translate(key)));
}
for(const el of document.querySelectorAll('[aria-label],[placeholder]')){
  for(const attr of ['aria-label','placeholder']){
    const key=el.getAttribute(attr);
    if(key)staticLabels.push(()=>el.setAttribute(attr,translate(key)));
  }
}
function renderLanguage(){
  document.documentElement.lang=language;
  for(const update of staticLabels)update();
  const toggle=document.getElementById('language');
  toggle.textContent=language==='en'?'中文':'EN';
  toggle.lang=language==='en'?'zh-CN':'en';
  toggle.title=language==='en'?'切换到简体中文':'Switch to English';
  toggle.setAttribute('aria-label',toggle.title);
}
renderLanguage();
