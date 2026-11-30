import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const REQUIRED_ENV_KEYS = [
  'POSTGRES_PASSWORD',
  'DATABASE_URL',
  'REDIS_URL',
  'SESSION_SECRET',
  'TOKEN_ENCRYPTION_KEY',
  'WEBHOOK_SECRET',
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Parser minimalista: suficiente para chaves simples do .env, sem interpretar valores. */
export function parseEnv(content) {
  const result = {};
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function mergedEnv(fileEnv = {}, processEnv = process.env) {
  // Variáveis já exportadas no shell têm prioridade sobre o .env, como no dotenv.
  return { ...fileEnv, ...processEnv };
}

export function missingRequired(env, keys = REQUIRED_ENV_KEYS) {
  return keys.filter((key) => !String(env[key] ?? '').trim());
}

export function isLocalUrl(value) {
  try {
    return LOCAL_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function dockerignoreIssues(content) {
  const patterns = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const required = ['.env', '.git', 'node_modules', 'dist', '.next', 'coverage', '*.log'];
  return required.filter((pattern) => !patterns.includes(pattern));
}

export function dockerfileReferences(composeContent) {
  return [...composeContent.matchAll(/dockerfile:\s*['"]?([^'"\s]+)/g)].map((match) => match[1]);
}

export function missingDockerfiles(composeContent, root = ROOT) {
  return dockerfileReferences(composeContent).filter(
    (reference) => !existsSync(join(root, reference)),
  );
}

/** No Windows, `corepack`/`docker` são shims .cmd/.exe exigindo `cmd.exe /c`. */
function spawnCommand(command, args, options) {
  if (process.platform !== 'win32') {
    return spawnSync(command, args, { ...options, shell: false });
  }
  return spawnSync('cmd.exe', ['/c', command, ...args], { ...options, shell: false });
}

function run(label, command, args, env) {
  console.log(`\n→ ${label}`);
  const result = spawnCommand(command, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} falhou (exit ${result.status ?? 'sinal'})`);
}

async function smoke(baseUrl) {
  if (!isLocalUrl(baseUrl)) {
    throw new Error('RELEASE_SMOKE_URL deve apontar para localhost/127.0.0.1; production é proibido');
  }
  const probes = ['/health', '/health/ready', '/metrics', '/openapi.json'];
  console.log(`\n→ smoke local em ${baseUrl}`);
  for (const path of probes) {
    const response = await fetch(new URL(path, baseUrl));
    if (!response.ok) throw new Error(`${path} respondeu HTTP ${response.status}`);
    console.log(`  ok  ${path} (${response.status})`);
  }
}

export async function main() {
  const envPath = join(ROOT, '.env');
  const fileEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {};
  const env = mergedEnv(fileEnv);
  const failures = [];

  const missing = missingRequired(env);
  if (missing.length) failures.push(`variáveis obrigatórias ausentes: ${missing.join(', ')}`);

  for (const [name, value] of [
    ['DATABASE_URL', env.DATABASE_URL],
    ['REDIS_URL', env.REDIS_URL],
  ]) {
    if (value && !isLocalUrl(value)) {
      failures.push(`${name} deve apontar para localhost/127.0.0.1 nesta checagem local`);
    }
  }

  const ignorePath = join(ROOT, '.dockerignore');
  if (!existsSync(ignorePath)) {
    failures.push('.dockerignore ausente');
  } else {
    const missingIgnores = dockerignoreIssues(readFileSync(ignorePath, 'utf8'));
    if (missingIgnores.length) failures.push(`.dockerignore sem: ${missingIgnores.join(', ')}`);
  }

  const composePath = join(ROOT, 'docker-compose.yml');
  if (!existsSync(composePath)) {
    failures.push('docker-compose.yml ausente');
  } else {
    const compose = readFileSync(composePath, 'utf8');
    const missingFiles = missingDockerfiles(compose);
    if (missingFiles.length) failures.push(`Dockerfiles ausentes: ${missingFiles.join(', ')}`);
  }

  if (failures.length) {
    for (const failure of failures) console.error(`✗ ${failure}`);
    throw new Error('checagem de pré-release falhou');
  }
  console.log('✓ ambiente, .dockerignore e Dockerfiles validados (valores não exibidos)');

  const docker = spawnCommand('docker', ['compose', 'version'], { cwd: ROOT, stdio: 'ignore' });
  if (!docker.error && docker.status === 0) {
    run('docker compose config', 'docker', ['compose', 'config', '--quiet'], env);
  } else {
    console.log('\n! Docker indisponível: pulando `docker compose config` (não é uma falha de código)');
  }

  run('prisma migrate status (local)', 'corepack', [
    'pnpm',
    '--filter',
    '@bothub/api',
    'exec',
    'prisma',
    'migrate',
    'status',
  ], env);
  run('verify:release', 'corepack', ['pnpm', 'verify:release'], env);

  if (process.env.RELEASE_SMOKE_URL) await smoke(process.env.RELEASE_SMOKE_URL);
  else console.log('\n! RELEASE_SMOKE_URL não definido: smoke HTTP opcional não executado');

  console.log('\nrelease local: OK');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\nrelease local: FALHOU — ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
