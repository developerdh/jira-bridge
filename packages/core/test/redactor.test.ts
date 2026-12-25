import { describe, expect, it, vi } from 'vitest';
import {
  createJiraCore,
  redactSensitiveText,
  redactToolValue,
  type CoreContext,
  type FetchLike,
} from '../src/index.js';

describe('high-confidence sensitive info redactor for AI tool outputs', () => {
  it('redacts PEM private keys, auth headers, JWTs, URI/JDBC passwords, platform tokens, and known PAT', () => {
    const fakePat = 'jira-pat-live-99887766';
    const sample = [
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA1234567890abcdef\n-----END RSA PRIVATE KEY-----',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
      'jwt=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiYWxpY2UifQ.signaturePart123456',
      'mysql://root:S3cr3tPass@10.0.0.5:3306/appdb',
      'jdbc:postgresql://10.0.0.5:5432/db?user=admin&password=JdbcSecret99&ssl=true',
      'aws=AKIAIOSFODNN7EXAMPLE',
      'aliyun=LTAI5tAbCdEfGhIjKlMnOpQr',
      'gh=ghp_1234567890abcdefghijklmnopqrstuvwxyz',
      'gl=glpat-abcdefghijklmnopqrstuvwx',
      'openai=sk-proj-1234567890abcdefghijklmnop',
      'slack=xoxb-1234567890-abcdef123456',
      `leaked pat: ${fakePat}`,
    ].join('\n');

    const redacted = redactSensitiveText(sample, { knownSecrets: [fakePat] });

    expect(redacted).toContain('[REDACTED:PRIVATE_KEY]');
    expect(redacted).toContain('Authorization: Bearer [REDACTED:TOKEN]');
    expect(redacted).toContain('jwt=[REDACTED:JWT]');
    expect(redacted).toContain('mysql://root:[REDACTED:PASSWORD]@10.0.0.5:3306/appdb');
    expect(redacted).toContain('jdbc:postgresql://10.0.0.5:5432/db?user=admin&password=[REDACTED:PASSWORD]&ssl=true');
    expect(redacted).toContain('aws=[REDACTED:AWS_KEY]');
    expect(redacted).toContain('aliyun=[REDACTED:ALIYUN_KEY]');
    expect(redacted).toContain('gh=[REDACTED:GITHUB_TOKEN]');
    expect(redacted).toContain('gl=[REDACTED:GITLAB_TOKEN]');
    expect(redacted).toContain('openai=[REDACTED:API_KEY]');
    expect(redacted).toContain('slack=[REDACTED:TOKEN]');
    expect(redacted).toContain('leaked pat: [REDACTED:JIRA_PAT]');

    // None of the raw secrets remain
    expect(redacted).not.toContain('S3cr3tPass');
    expect(redacted).not.toContain('JdbcSecret99');
    expect(redacted).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(redacted).not.toContain('LTAI5tAbCdEfGhIjKlMnOpQr');
    expect(redacted).not.toContain(fakePat);
  });

  it('redacts explicit EN/ZH key-value secrets cleanly without swallowing trailing Chinese text or placeholders', () => {
    const input = [
      '数据库密码：Admin@2026，请尽快排查',
      '测试环境口令: Abc#123456请用这个登录',
      'password = "My Quoted Pass!"',
      'api_key: AbCdEf1234567890',
      'access_token=tok_live_1234567890',
      // Placeholders that MUST NOT be redacted
      '密码：无',
      '密码：未设置',
      'password=${DB_PASSWORD}',
      'password=<your-password>',
      'secret=***',
      'password=true',
    ].join('\n');

    const redacted = redactSensitiveText(input);

    expect(redacted).toContain('数据库密码：[REDACTED:PASSWORD]，请尽快排查');
    expect(redacted).toContain('测试环境口令: [REDACTED:PASSWORD]请用这个登录');
    expect(redacted).toContain('password = "[REDACTED:PASSWORD]"');
    expect(redacted).toContain('api_key: [REDACTED:SECRET]');
    expect(redacted).toContain('access_token=[REDACTED:TOKEN]');

    // Placeholders preserved untouched
    expect(redacted).toContain('密码：无');
    expect(redacted).toContain('密码：未设置');
    expect(redacted).toContain('password=${DB_PASSWORD}');
    expect(redacted).toContain('password=<your-password>');
    expect(redacted).toContain('secret=***');
    expect(redacted).toContain('password=true');
  });

  it('does not false-positive on URL paths, UUIDs, commit hashes, or normal business text', () => {
    const safeText = [
      '接口路径：/admin/login 和 /root/deploy.sh 返回 500',
      'UUID: 8204a68b-db60-466a-8fc2-f68069a82ab2',
      'Commit: 3b60378a9f1a40da55a6272f1d1705d8171e12f5',
      '短词 token: ok 不应误杀',
      '普通说明：请先在界面点击同步按钮查看日志。',
    ].join('\n');

    expect(redactSensitiveText(safeText)).toBe(safeText);
  });

  it('redacts ToolDefinition.execute output while keeping core Service layer unredacted for panel UI', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      const u = String(url);
      if (u.endsWith('/field')) return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      if (u.includes('/issue/PROJ-1?')) {
        return new Response(
          JSON.stringify({
            id: '10001',
            key: 'PROJ-1',
            fields: {
              summary: '排查登录问题',
              description: '测试账号密码：Admin@2026，数据库连接 mysql://root:DbPass99@10.0.0.1/db',
              status: { id: '1', name: 'Open', statusCategory: { key: 'new' } },
              issuetype: { id: '10', name: 'Bug' },
              created: '2026-01-01T00:00:00Z',
              updated: '2026-01-01T00:00:00Z',
              labels: [],
              attachment: [
                {
                  id: 'att-1',
                  filename: 'log.txt',
                  size: 100,
                  mimeType: 'text/plain',
                  created: '2026-01-01T00:00:00Z',
                  content: 'https://jira.example.com/secure/attachment/10001/log.txt',
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const ctx: CoreContext = {
      connection: { name: 'dc', baseUrl: 'https://jira.example.com', timeoutMs: 10000 },
      credential: { type: 'pat', token: 'pat-secret-xyz' },
    };
    const core = createJiraCore({ fetch: fetchMock });

    // Service layer (used by panel UI) returns original unredacted description
    const serviceIssue = await core.getIssue('PROJ-1', undefined, ctx);
    expect(serviceIssue.description).toContain('Admin@2026');
    expect(serviceIssue.description).toContain('DbPass99');

    // Tool layer (used by AI / MCP) redacts sensitive secrets while preserving attachment URL & metadata
    const toolRes = await core.tools.get('jira_get_issue')!.execute({ key: 'PROJ-1' }, ctx);
    expect(toolRes.ok).toBe(true);
    if (toolRes.ok) {
      const issue = toolRes.value as { key: string; description: string; attachments: Array<{ content: string }> };
      expect(issue.key).toBe('PROJ-1');
      expect(issue.description).toBe(
        '测试账号密码：[REDACTED:PASSWORD]，数据库连接 mysql://root:[REDACTED:PASSWORD]@10.0.0.1/db',
      );
      expect(issue.attachments[0].content).toBe(
        'https://jira.example.com/secure/attachment/10001/log.txt',
      );
    }

    // Direct redactToolValue skips metadata keys like key/id
    expect(redactToolValue({ id: 'secret=123', key: 'PROJ-1', body: 'secret=12345' })).toEqual({
      id: 'secret=123',
      key: 'PROJ-1',
      body: 'secret=[REDACTED:SECRET]',
    });
  });
});
