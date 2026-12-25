import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

const FORBIDDEN_DEP_PATTERNS = [
  /dsh/i,
  /mcp/i,
  /@jira-bridge\/mcp-server/i,
  /agent-sdk/i,
];

const FORBIDDEN_SOURCE_PATTERNS = [
  { name: 'shell concept workspaceId', regex: /\bworkspaceId\b/ },
  { name: 'shell concept sessionId', regex: /\bsessionId\b/ },
  { name: 'shell concept workspaceRegistry', regex: /\bworkspaceRegistry\b/ },
  { name: 'MCP concept McpSession', regex: /\bMcpSession\b/ },
  { name: 'MCP header Mcp-Session-Id', regex: /Mcp-Session-Id/ },
  { name: 'shell package dsh-jira-panel', regex: /dsh-jira-panel/ },
  { name: 'MCP package import', regex: /@jira-bridge\/mcp-server/ },
];

function collectSourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (['.ts', '.js', '.mjs', '.cjs'].includes(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

export function checkCoreBoundary({
  corePackageJsonPath = resolve(repoRoot, 'packages', 'core', 'package.json'),
  coreSrcDir = resolve(repoRoot, 'packages', 'core', 'src'),
  mcpSrcDir = resolve(repoRoot, 'packages', 'mcp-server', 'src'),
} = {}) {
  const errors = [];

  if (!existsSync(corePackageJsonPath)) {
    errors.push(`Missing core package.json: ${corePackageJsonPath}`);
  } else {
    const pkg = JSON.parse(readFileSync(corePackageJsonPath, 'utf8'));
    for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = pkg[section] ?? {};
      for (const depName of Object.keys(deps)) {
        for (const pattern of FORBIDDEN_DEP_PATTERNS) {
          if (pattern.test(depName)) {
            errors.push(`Forbidden core dependency in ${section}: ${depName}`);
          }
        }
      }
    }
  }

  for (const file of collectSourceFiles(coreSrcDir)) {
    const content = readFileSync(file, 'utf8');
    for (const { name, regex } of FORBIDDEN_SOURCE_PATTERNS) {
      if (regex.test(content)) {
        errors.push(`Boundary violation (${name}) in ${file}`);
      }
    }
  }

  if (mcpSrcDir && existsSync(mcpSrcDir)) {
    for (const file of collectSourceFiles(mcpSrcDir)) {
      const content = readFileSync(file, 'utf8');
      if (/@jira-bridge\/core\/src\//.test(content)) {
        errors.push(`Forbidden internal core import in ${file}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkCoreBoundary();
  if (!result.ok) {
    console.error('[check-boundary] FAILED:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log('[check-boundary] OK: core has zero shell/agent dependencies and concepts.');
}
