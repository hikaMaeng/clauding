import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const dir=process.argv[2];
const {executable,configPath,read}=await import(pathToFileURL(join(dir,'profile.mjs')));
const wrap=name=>join(dir,name+'-vscode'+(process.platform==='win32'?'.exe':''));
console.log('Claude Code',execFileSync(wrap('clauding'),[executable('claude'),'--version'],{encoding:'utf8',timeout:20000}).trim());
const child=spawn(wrap('codexing'),['app-server'],{stdio:['pipe','pipe','pipe']});
const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n');
let account=false, model=false, init=false;
const timer=setTimeout(()=>{child.kill();process.exit(2)},30000);
child.on('exit',()=>{clearTimeout(timer);if(!(account&&model&&init))process.exitCode=1;});
child.stderr.on('data',data=>{if(!init)console.error(data.toString().slice(0,160))});
createInterface({input:child.stdout}).on('line',line=>{
 const {id,result,error}=JSON.parse(line);
 if(error)throw Error(JSON.stringify(error).slice(0,200));
 if(id===1){
   init=true; send('initialized',{});send('account/read',{refreshToken:false},2);send('model/list',{},3)
 } else if(id===2){
   console.log('requiresOpenaiAuth',result.requiresOpenaiAuth);
   assert.equal(result.requiresOpenaiAuth,false);account=true;
 } else if(id===3){
   console.log('catalog',result.data.map(m=>m.model));
   assert.ok(result.data.some(m=>m.model===read(configPath).model));model=true;
 }
 if(account&&model)child.stdin.end();
});
send('initialize',{clientInfo:{name:'onprem_qa',title:'VS Code Onprem QA',version:'1.0.0'}},1);
