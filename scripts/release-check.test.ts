import { describe, expect, it } from 'vitest';
import {
  REQUIRED_ENV_KEYS,
  dockerfileReferences,
  dockerignoreIssues,
  isLocalUrl,
  mergedEnv,
  missingDockerfiles,
  missingRequired,
  parseEnv,
} from './release-check.mjs';

describe('checagem de release local', () => {
  it('parseia .env sem executar valores', () => {
    expect(
      parseEnv('# comentário\nSESSION_SECRET="segredo com espaço"\nFLAG=true\nINVALIDO\n'),
    ).toEqual({ SESSION_SECRET: 'segredo com espaço', FLAG: 'true' });
  });

  it('dá prioridade ao ambiente já exportado e aponta chaves ausentes', () => {
    expect(mergedEnv({ SESSION_SECRET: 'arquivo' }, { SESSION_SECRET: 'shell' })).toMatchObject({
      SESSION_SECRET: 'shell',
    });
    expect(missingRequired({ SESSION_SECRET: 'ok' }, ['SESSION_SECRET', 'WEBHOOK_SECRET'])).toEqual([
      'WEBHOOK_SECRET',
    ]);
    expect(REQUIRED_ENV_KEYS).toContain('TOKEN_ENCRYPTION_KEY');
  });

  it('exige ignores de segredos e artefatos no Docker', () => {
    expect(dockerignoreIssues('.env\n.git\nnode_modules\ndist\n.next\ncoverage\n*.log\n')).toEqual([]);
    expect(dockerignoreIssues('.env\nnode_modules\n')).toEqual(['.git', 'dist', '.next', 'coverage', '*.log']);
  });

  it('localiza os Dockerfiles referenciados no Compose', () => {
    const compose = "build:\n  context: .\n  dockerfile: apps/api/Dockerfile\n  dockerfile: apps/web/Dockerfile\n";
    expect(dockerfileReferences(compose)).toEqual([
      'apps/api/Dockerfile',
      'apps/web/Dockerfile',
    ]);
    expect(missingDockerfiles(compose)).toEqual([]);
    expect(missingDockerfiles('dockerfile: nao/existe/Dockerfile')).toEqual([
      'nao/existe/Dockerfile',
    ]);
  });

  it('aceita apenas URLs locais para smoke e dependências', () => {
    expect(isLocalUrl('http://localhost:3001')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:5432')).toBe(true);
    expect(isLocalUrl('https://bothub.example.com')).toBe(false);
    expect(isLocalUrl('postgresql://bot:bot@db.producao:5432/bothub')).toBe(false);
    expect(isLocalUrl('não é URL')).toBe(false);
  });
});
