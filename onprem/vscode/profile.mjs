import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { endpoint } from './clauding/gateway.mjs';

export const root = import.meta.dirname;
export const profile = join(homedir(), '.onprem-code');
export const windows = process.platform === 'win32';
export const configPath = join(profile,'api.json');
export const read = path => JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
export const versions = read(join(root,'versions.json'));
export const extensionDir = join(profile,'extensions');
export const tools = {
  claude: ['anthropic.claude-code', 'resources/native-binary/claude'],
  codex: ['openai.chatgpt', 'bin/'+(windows?'windows':'linux')+'-x86_64/codex']
};
export function executable(name) {
  const [id,path] = tools[name];
  const entry = read(join(extensionDir,'extensions.json')).find(e=>e.identifier.id.toLowerCase()===id);
  const folder = entry?.relativeLocation;
  if (!folder || !/^[a-z0-9._-]+$/i.test(folder) || !folder.startsWith(id+'-') ||
      entry.version !== versions[name]) throw new Error('Expected '+id+' '+versions[name]+' in isolated profile');
  const exe = join(extensionDir,folder,path+(windows?'.exe':''));
  if (!existsSync(exe)) throw new Error('Missing extension binary '+exe);
  return exe;
}
function create(path,value) {
  if (!existsSync(path)) writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
}
export function prepare(url) {
  const baseUrl = endpoint(url || 'http://127.0.0.1:18180').href.replace(/\/$/,'');
  const user = join(profile,'data','User');
  for (const dir of [user,extensionDir,join(profile,'claude'),join(profile,'codex')]) {
    mkdirSync(dir,{recursive:true,mode:0o700});
  }
  create(configPath,{baseUrl,model:'qwen38-27b',contextTokens:150000});
  if (url && read(configPath).baseUrl !== baseUrl) throw new Error('Existing address preserved. Edit '+configPath);
  create(join(profile,'claude','.claude.json'),{hasCompletedOnboarding:true,theme:'dark'});
  const file = join(user,'settings.json');
  const settings = existsSync(file)?read(file):{};
  const wrapper = name=>resolve(root,name+(windows?'.exe':''));
  Object.assign(settings,{
    'update.mode':'none','extensions.autoCheckUpdates':false,'extensions.autoUpdate':false,
    'telemetry.telemetryLevel':'off','workbench.enableExperiments':false,
    'workbench.startupEditor':'none','git.autofetch':false,
    'claudeCode.claudeProcessWrapper':wrapper('clauding-vscode'),
    'claudeCode.disableLoginPrompt':true,'claudeCode.hideOnboarding':true,'claudeCode.useTerminal':false,
    'chatgpt.cliExecutable':wrapper('codexing-vscode'),
    'chatgpt.runCodexInWindowsSubsystemForLinux':false,
    'chatgpt.openOnStartup':false
  });
  writeFileSync(file,JSON.stringify(settings,null,2)+'\n',{mode:0o600});
  console.log('Dedicated profile:',profile, 'API:',read(configPath).baseUrl);
}
