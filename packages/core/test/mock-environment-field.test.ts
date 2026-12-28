import { describe, expect, it } from 'vitest';
import { mockEnvironmentText, redactToolValue } from '../src/index.js';

describe('mockEnvironmentText: structured environment field redaction', () => {
  it('1. masks mixed pre-release environment with IP, port and slash credentials', () => {
    const out = mockEnvironmentText('预发环境 10.12.34.56:8080 admin/P@ssw0rd!');
    expect(out).toContain('预发环境');
    expect(out).toContain('***');
    expect(out).not.toContain('10.12.34.56');
    expect(out).not.toContain('admin/P@ssw0rd!');
  });

  it('2. masks Jira wiki links without swallowing trailing Chinese text', () => {
    const out = mockEnvironmentText('详见 [https://jira.example.com/browse/PROJ-1|缺陷单]，请排查');
    expect(out).toContain('https:' + '//j***.***.com/***');
    expect(out).toContain('缺陷单');
    expect(out).toContain('请排查');
    expect(out).not.toContain('jira.example.com');
  });

  it('3. preserves safe slash platform pairs', () => {
    const out = mockEnvironmentText('覆盖 iOS/Android 与 H5/Web 客户端');
    expect(out).toContain('iOS/Android');
    expect(out).toContain('H5/Web');
    expect(out).toContain('客户端');
  });

  it('4. masks addresses tightly adjacent to Chinese parentheses', () => {
    const out = mockEnvironmentText('数据库连接（10.0.0.1:3306）正常');
    expect(out).toContain('（10.*.*.1:***）');
    expect(out).not.toContain('10.0.0.1');
  });

  it('5. masks a password disguised with a safe-word prefix', () => {
    const out = mockEnvironmentText('dev_S3cr3tPass2026');
    expect(out).toBe('d***6');
  });

  it('6. masks credential values even when equal to a whitelisted word', () => {
    const out = mockEnvironmentText('password: test');
    expect(out).toBe('password: [REDACTED:PASSWORD]');
  });

  it('7. normalizes full-width ASCII bypasses', () => {
    const out = mockEnvironmentText('mysql：//root：P@ss@10.0.0.1：3306／db');
    expect(out).toBe('mysql:' + '//***@10.*.*.1:***/***');
    expect(out).not.toContain('P@ss');
    expect(out).not.toContain('10.0.0.1');
  });

  it('8. masks space-split IPv4 and port', () => {
    const out = mockEnvironmentText('网关 10 . 12 . 34 . 56 : 8080');
    expect(out).toContain('***');
    expect(out).not.toContain('10 . 12 . 34 . 56');
  });

  it('9. masks digit runs of 6 or more characters', () => {
    const out = mockEnvironmentText('工单号 123456789 与 2026');
    expect(out).toContain('1***9');
    expect(out).toContain('2026');
    expect(out).not.toContain('123456789');
  });

  it('10. masks JDBC URLs and passwords containing @ without authority offset drift', () => {
    const out = mockEnvironmentText('jdbc:mysql://root:P@ss@10.0.0.1:3306/db');
    expect(out).toBe('jdbc:mysql:' + '//***@10.*.*.1:***/***');
    expect(out).not.toContain('P@ss');
    expect(out).not.toContain('10.0.0.1');
  });

  it('11. masks IPv6 compressed and bracketed forms', () => {
    const out = mockEnvironmentText('节点 2001:db8::1 与 [2001:db8::1]:8080');
    expect(out).toContain('节点 *** 与 [***]:***');
    expect(out).not.toContain('2001:db8');
  });

  it('12. masks bare domains and emails', () => {
    const out = mockEnvironmentText('staging.internal.local 联系 ops@example.com');
    expect(out).toContain('s***.***.local 联系 ***@e***.com');
    expect(out).not.toContain('staging.internal.local');
    expect(out).not.toContain('ops@example.com');
  });

  it('13. fully redacts JWTs and cloud platform keys without keeping ends', () => {
    const out = mockEnvironmentText(
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4 AKIAIOSFODNN7EXAMPLE',
    );
    expect(out).toContain('[REDACTED:JWT]');
    expect(out).toContain('[REDACTED:AWS_KEY]');
    expect(out).not.toContain('SflKxwR');
    expect(out).not.toContain('AKIAIOSFODNN7EXAMPLE');
  });

  it('14. fully masks tokens shorter than 5 characters', () => {
    expect(mockEnvironmentText('abc xy')).toBe('*** ***');
  });

  it('15. masks URL-encoded passwords', () => {
    const out = mockEnvironmentText('https://svc:P%40ss%20w0rd@host.internal/api');
    expect(out).toBe('https:' + '//***@h***.internal/***');
    expect(out).not.toContain('P%40ss');
  });

  it('16. masks connection strings inside environment variable assignments', () => {
    const out = mockEnvironmentText('DATABASE_URL=postgres://u:DbPass99@host.internal:5432/db');
    expect(out).toContain('=');
    expect(out).toContain('***');
    expect(out).not.toContain('DbPass99');
    expect(out).not.toContain('host.internal');
  });

  it('17. preserves safe environment words and short version numbers', () => {
    const out = mockEnvironmentText('prod windows chrome ios android uat v2.3.1 128 2026');
    expect(out).toBe('prod windows chrome ios android uat v2.3.1 128 2026');
  });

  it('18. masks labeled port values with fixed ***', () => {
    expect(mockEnvironmentText('端口 8080')).toBe('端口:***');
    expect(mockEnvironmentText('port: 3306')).toBe('port:***');
    expect(mockEnvironmentText('端口 8080')).not.toContain('8080');
  });

  it('19. masks Chinese labeled credentials', () => {
    expect(mockEnvironmentText('密码 1234')).toBe('密码:***');
    expect(mockEnvironmentText('账号 admin')).toBe('账号:***');
    expect(mockEnvironmentText('密码 1234')).not.toContain('1234');
  });

  it('20. fully redacts PEM keys and Authorization headers', () => {
    const out = mockEnvironmentText(
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA1234567890abcdef\n-----END RSA PRIVATE KEY-----\nAuthorization: Bearer SecretToken987',
    );
    expect(out).toContain('[REDACTED:PRIVATE_KEY]');
    expect(out).toContain('Authorization: Bearer [REDACTED:TOKEN]');
    expect(out).not.toContain('MIIEpAIB');
    expect(out).not.toContain('SecretToken987');
  });

  it('mounts in redactToolValue for top-level and self-describing environment fields', () => {
    const plain = redactToolValue({ environment: '10.0.0.1:3306 admin/P@ssw0rd!', summary: 'prod' });
    expect(plain.environment).not.toContain('10.0.0.1');
    expect(plain.summary).toBe('prod');

    const descriptor = redactToolValue({
      fields: {
        environment: { id: 'environment', name: '环境', value: '192.168.1.10:8080' },
      },
      list: [{ id: 'environment', value: 'staging.internal.local' }],
    });
    expect(descriptor.fields.environment.value).toBe('192.*.*.10:***');
    expect(descriptor.fields.environment.name).toBe('环境');
    expect(descriptor.list[0].value).toBe('s***.***.local');
    expect(descriptor.list[0].id).toBe('environment');
  });

  it('stays linear under ReDoS stress input (< 50ms)', () => {
    const stress = `${'a'.repeat(20000)} ${'10.12.34.56:8080 admin/P@ssw0rd! '.repeat(600)}`;
    const started = performance.now();
    const out = mockEnvironmentText(stress);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(50);
    expect(out).not.toContain('10.12.34.56');
    expect(out).not.toContain('P@ssw0rd');
  });
});
