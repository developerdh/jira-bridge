import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCoreBoundary } from '../../../scripts/check-boundary.mjs';
import { runPrepackCore } from '../../../scripts/prepack-core.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

describe('boundary & prepack checks (Tasks 1.1 ~ 1.3)', () => {
  it('passes boundary check on actual @jira-bridge/core package', () => {
    const res = checkCoreBoundary();
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('has zero shell/agent dependencies and version 0.1.0 in core package.json', () => {
    const corePkg = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'packages/core/package.json'), 'utf8'),
    );
    expect(corePkg.name).toBe('@jira-bridge/core');
    expect(corePkg.version).toBe('0.1.0');
    expect(Object.keys(corePkg.dependencies ?? {})).toEqual([]);
    expect(corePkg.files).toContain('core-contract.md');
    expect(corePkg.files).toContain('07-config-and-constraints.md');
  });

  it('fails boundary check when core source introduces shell concept or dependency', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'jb-boundary-'));
    try {
      const srcDir = join(tempDir, 'src');
      mkdirSync(srcDir, { recursive: true });
      const pkgPath = join(tempDir, 'package.json');

      writeFileSync(
        pkgPath,
        JSON.stringify({
          name: '@jira-bridge/core',
          dependencies: { 'dsh-jira-panel': '0.1.0' },
        }),
      );
      writeFileSync(
        join(srcDir, 'bad.ts'),
        'export const bad = { workspaceId: "ws-1", sessionId: "s-1" };\n',
      );

      const res = checkCoreBoundary({
        corePackageJsonPath: pkgPath,
        coreSrcDir: srcDir,
        mcpSrcDir: undefined,
      });

      expect(res.ok).toBe(false);
      expect(res.errors.some((e: string) => e.includes('dsh-jira-panel'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('workspaceId'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('sessionId'))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prepack copies both spec files byte-for-byte into packages/core', () => {
    const copied = runPrepackCore(REPO_ROOT);
    expect(copied).toHaveLength(2);

    const srcContract = readFileSync(resolve(REPO_ROOT, 'docs/core-contract.md'));
    const destContract = readFileSync(resolve(REPO_ROOT, 'packages/core/core-contract.md'));
    expect(destContract.equals(srcContract)).toBe(true);

    const srcConstraints = readFileSync(
      resolve(REPO_ROOT, 'docs/shared/07-config-and-constraints.md'),
    );
    const destConstraints = readFileSync(
      resolve(REPO_ROOT, 'packages/core/07-config-and-constraints.md'),
    );
    expect(destConstraints.equals(srcConstraints)).toBe(true);
  });
});
