import { spawn } from 'node:child_process';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { profile, configPath, executable, read } from './profile.mjs';
import { makeProvider, toml } from './codexing/provider.js';
import { startGateway as messages } from './clauding/gateway.mjs';
import { startGateway as responses } from './codexing/gateway.mjs';
import { superviseChild } from './codexing/lifecycle.js';

function catalog(config) {
  const body = JSON.stringify({models:[{
    slug:config.model, display_name:'Codexing · '+config.model, description:'Local Responses API',
    base_instructions:'You are a coding assistant. Use apply_patch for file edits and follow the available tool contracts.',
    default_reasoning_level:'none', supported_reasoning_levels:[], shell_type:'shell_command',
    visibility:'list',supported_in_api:true,priority:0,support_verbosity:false,
    apply_patch_tool_type:'freeform',input_modalities:['text'],context_window:config.contextTokens,
    experimental_supported_tools:[],truncation_policy:{mode:'tokens',limit:10000}
  }]});
  const path=join(profile,'codex',createHash('sha256').update(body).digest('hex')+'.json');
  if (!existsSync(path)) writeFileSync(path,body,{flag:'wx',mode:0o600});
  if (readFileSync(path,'utf8')!==body) throw new Error('Model catalog was changed');
  return path;
}

export async function launch(name,args) {
  const config=read(configPath);
  if (config.model!=='qwen38-27b' || config.contextTokens!==150000) throw new Error('Unexpected model configuration');
  const command=executable(name);
  let env={...process.env};
  for (const key of Object.keys(env)) {
    if (/^(?:ANTHROPIC_|OPENAI_|CODEX_API_KEY$|CODEXING_AUTH_TOKEN$|CLAUDE_CODE_(?:OAUTH_TOKEN|USE_.*)|(?:https?|all|no)_proxy$|NODE_USE_ENV_PROXY$)/i.test(key)) delete env[key];
  }
  const claude=name==='claude';
  const gateway=await (claude?messages:responses)(config);
  try {
    if (claude) {
      const binary=args.shift();
      if (!binary || resolve(binary)!==command) throw new Error('Unexpected Claude executable');
      Object.assign(env,{
        CLAUDE_CONFIG_DIR:join(profile,'claude'),ANTHROPIC_BASE_URL:gateway.baseUrl,
        ANTHROPIC_AUTH_TOKEN:gateway.authToken,ANTHROPIC_MODEL:config.model,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',
        CLAUDE_CODE_MAX_CONTEXT_TOKENS:String(config.contextTokens),CLAUDE_CODE_SUBAGENT_MODEL:config.model,
        ANTHROPIC_DEFAULT_HAIKU_MODEL:config.model,ANTHROPIC_DEFAULT_SONNET_MODEL:config.model,
        ANTHROPIC_DEFAULT_OPUS_MODEL:config.model
      });
      if (args.includes('--print') || args.includes('-p') || args.includes('stream-json')) {
        const i=args.indexOf('--model');
        if (i>=0) args[i+1]=config.model;
        else args.unshift('--model',config.model);
        if (!args.some(a=>a.startsWith('--setting-sources'))) args.unshift('--setting-sources','user');
      }
    } else {
      env.CODEX_HOME=join(profile,'codex');
      const i=args.indexOf('app-server');
      if (i>=0) {
        const provider=makeProvider({...config,baseUrl:gateway.baseUrl,authToken:gateway.authToken},env,'codexing_onprem');
        env=provider.env;
        args.splice(i,0,...provider.args,'-c','model_catalog_json='+toml(catalog(config)),
          '-c','cli_auth_credentials_store="file"','-c','web_search="disabled"',
          '-c','check_for_update_on_startup=false','-c','analytics.enabled=false','-c','feedback.enabled=false');
      }
    }
    // VS Code gives the adapter non-blocking pipes. Use fresh child pipes for the CLI.
    const child=spawn(command,args,{env,stdio:['pipe','pipe','inherit'],windowsHide:true});
    child.stdin.on('error',e=>{ if(e.code!=='EPIPE') console.error(e.message); });
    process.stdin.pipe(child.stdin);
    child.stdout.pipe(process.stdout,{end:false});
    try { process.exitCode=await superviseChild(child); }
    finally { process.stdin.unpipe(child.stdin); process.stdin.pause(); }
  } finally { gateway.close(); }
}
