import { normalizeEndpoint } from './endpoint.js';

/** Every alias Claude Code may request must name a model the selected server has. */
export const modelVariables = ['CLAUDE_CODE_SUBAGENT_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL'];

/** Apply connection overrides only to the Claude Code subprocess. */
export function makeEnvironment(config, inherited = process.env, platform = process.platform) {
  const settings = {
    ANTHROPIC_BASE_URL: normalizeEndpoint(config.baseUrl),
    ANTHROPIC_AUTH_TOKEN: config.authToken?.trim() || 'lmstudio',
    ANTHROPIC_API_KEY: null,
    ANTHROPIC_CUSTOM_HEADERS: null,
    CLAUDE_CODE_OAUTH_TOKEN: null,
    CLAUDE_CODE_USE_BEDROCK: null,
    CLAUDE_CODE_USE_VERTEX: null,
    CLAUDE_CODE_USE_FOUNDRY: null,
    ANTHROPIC_SMALL_FAST_MODEL: null,
    ...Object.fromEntries(modelVariables.map(name => [name, config.model.trim()])),
    CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
  if (config.contextTokens != null) settings.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(config.contextTokens);
  const env = { ...inherited };
  for (const key of Object.keys(env)) {
    if (Object.hasOwn(settings, platform === 'win32' ? key.toUpperCase() : key)) delete env[key];
  }
  for (const [key, value] of Object.entries(settings)) {
    if (value != null) env[key] = value;
  }
  return bypassProxy(env);
}

/** Keep loopback relay traffic away from a configured corporate proxy. */
export function bypassProxy(env) {
  const keys = Object.keys(env).filter(key => key.toUpperCase() === 'NO_PROXY');
  for (const key of keys.length ? keys : ['NO_PROXY']) {
    if (!env[key]?.split(',').includes('127.0.0.1')) env[key] = [env[key], '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  }
  return env;
}
