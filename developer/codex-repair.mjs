// Request one bounded source-only proposal from the developer's Codex CLI.
import { spawn } from 'node:child_process';
import { constants, accessSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { MAX_SOURCE_BYTES } from './wat.mjs';

const MODEL = 'gpt-6.2-sol';
const TIMEOUT_MS = 120_000;
const MAX_EVENTS_BYTES = 256 * 1024;
const DISABLED_FEATURES = [
  'shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'browser_use',
  'browser_use_external', 'computer_use', 'multi_agent', 'goals', 'view_image',
  'tool_suggest', 'standalone_web_search', 'skill_mcp_dependency_install',
];
const CODEX_ENV_KEYS = new Set([
  'PATH', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'HOME', 'USERPROFILE', 'HOMEDRIVE',
  'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES',
  'TEMP', 'TMP', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR',
  'CODEX_HOME', 'LANG', 'LC_ALL',
]);

export function codexChildEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => CODEX_ENV_KEYS.has(key.toUpperCase())));
}

function executable(env) {
  const setting = env.SHARES_CODEX_BIN;
  if (setting && (!isAbsolute(setting) || (process.platform === 'win32' && !/\.exe$/iu.test(setting)))) {
    throw new Error('SHARES_CODEX_BIN must be an absolute path to the native Codex executable.');
  }
  if (setting || process.platform !== 'win32') return setting ?? 'codex';

  const path = Object.entries(env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? '';
  for (const directory of path.split(delimiter).filter(isAbsolute)) {
    const candidate = join(directory, 'codex.exe');
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Continue searching executable directories.
    }
  }
  throw new Error('Cannot find codex.exe. Set SHARES_CODEX_BIN to its absolute path or use prompt/apply.');
}

function codexArgs(directory, schemaPath, env, defaultModel) {
  const model = env.SHARES_CODEX_MODEL ?? defaultModel;
  if (model !== undefined && !/^[a-z0-9][a-z0-9._-]{0,63}$/iu.test(model)) throw new Error('Invalid SHARES_CODEX_MODEL.');
  return [
    '-a', 'never', 'exec', '--cd', directory, '--skip-git-repo-check', '--ephemeral',
    '--ignore-user-config', '--sandbox', 'read-only', ...(model ? ['--model', model] : []),
    '-c', 'model_reasoning_effort="medium"', '-c', 'web_search="disabled"',
    ...DISABLED_FEATURES.flatMap(feature => ['--disable', feature]),
    '--output-schema', schemaPath, '--color', 'never', '--json', '-',
  ];
}

function readJsonAnswer(stdout) {
  let finalMessage;
  let completed = false;
  for (const line of stdout.split(/\r?\n/u).filter(line => line.trim())) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      throw new Error('Codex returned an invalid event stream.');
    }
    if (event.type?.startsWith('item.')) {
      if (!['reasoning', 'agent_message'].includes(event.item?.type)) {
        throw new Error('Codex emitted an unexpected tool or action event.');
      }
      if (event.type === 'item.completed' && event.item.type === 'agent_message') finalMessage = event.item.text;
    }
    if (event.type === 'error' || event.type === 'turn.failed') throw new Error('The Codex turn failed.');
    if (event.type === 'turn.completed') completed = true;
  }
  if (!completed || typeof finalMessage !== 'string') throw new Error('Codex did not return a completed answer.');
  let answer;
  try {
    answer = JSON.parse(finalMessage);
  } catch {
    throw new Error('Codex did not return a JSON answer.');
  }
  return answer;
}

export function readCodexAnswer(stdout) {
  const answer = readJsonAnswer(stdout);
  if (typeof answer?.source !== 'string' || Object.keys(answer).length !== 1 || !answer.source.trim()
      || Buffer.byteLength(answer.source) > MAX_SOURCE_BYTES) {
    throw new Error('Codex did not return a small WAT source proposal.');
  }
  return answer.source;
}

function invoke(exe, args, cwd, prompt, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let byteCount = 0;
    let stopped;
    const stop = (message) => {
      stopped ??= new Error(message);
      child.kill();
    };
    const timer = setTimeout(() => stop('Codex exceeded its time limit.'), TIMEOUT_MS);
    child.stdout.on('data', chunk => {
      if (stopped) return;
      byteCount += chunk.length;
      if (byteCount > MAX_EVENTS_BYTES) stop('Codex exceeded its output limit.');
      else chunks.push(chunk);
    });
    child.stdin.on('error', () => stop('Could not send the repair prompt to Codex.'));
    child.on('error', () => {
      clearTimeout(timer);
      reject(new Error('Could not start the configured Codex CLI.'));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (stopped) reject(stopped);
      else if (code !== 0) reject(new Error('Codex exited unsuccessfully. Check CLI authentication, model access and version.'));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    child.stdin.end(prompt);
  });
}

async function query(prompt, env, schema, defaultModel) {
  const exe = executable(env);
  const directory = await mkdtemp(join(tmpdir(), 'shares-codex-'));
  try {
    const schemaPath = join(directory, 'answer.schema.json');
    await writeFile(schemaPath, JSON.stringify(schema), { mode: 0o600 });
    return await invoke(exe, codexArgs(directory, schemaPath, env, defaultModel), directory, prompt, codexChildEnv(env));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function suggestWithCodex(prompt, env = process.env) {
  return readCodexAnswer(await query(prompt, env, {
    type: 'object', properties: { source: { type: 'string' } },
    required: ['source'], additionalProperties: false,
  }, MODEL));
}

export async function reportWithCodex(prompt, env = process.env) {
  const required = ['hypothesis', 'evidence', 'uncertainty', 'nextCheck', 'recoveryPlan', 'stopCondition'];
  const properties = Object.fromEntries(required.map(key => [key, { type:'string' }]));
  return readJsonAnswer(await query(prompt, env, {
    type: 'object', properties, required, additionalProperties: false,
  }));
}
