import { copyFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

export function runPrepackCore(rootDir = repoRoot) {
  const coreDir = resolve(rootDir, 'packages', 'core');
  const copies = [
    {
      src: resolve(rootDir, 'docs', 'core-contract.md'),
      dest: resolve(coreDir, 'core-contract.md'),
    },
    {
      src: resolve(rootDir, 'docs', 'shared', '07-config-and-constraints.md'),
      dest: resolve(coreDir, '07-config-and-constraints.md'),
    },
  ];

  for (const { src, dest } of copies) {
    if (!existsSync(src)) {
      throw new Error(`Missing source spec file: ${src}`);
    }
    copyFileSync(src, dest);
    const srcBuf = readFileSync(src);
    const destBuf = readFileSync(dest);
    if (!srcBuf.equals(destBuf)) {
      throw new Error(`Copied spec file mismatch: ${dest}`);
    }
  }

  return copies.map((c) => c.dest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const copied = runPrepackCore();
  console.log(`[prepack-core] Copied ${copied.length} spec files to packages/core.`);
}
