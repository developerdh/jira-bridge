import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendAttachmentReferences,
  assertValidAttachmentId,
  createJiraCore,
  decodeAttachmentBase64,
  inferAttachmentMimeType,
  prepareAttachments,
  sanitizeAttachmentFilename,
  validateMimeType,
  type CoreContext,
  type FetchLike,
} from '../src/index.js';

const CTX: CoreContext = {
  connection: { name: 'dc', baseUrl: 'https://jira.example.com', timeoutMs: 10_000 },
  credential: { type: 'pat', token: 'pat-secret' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('attachment pure helpers & file preparation', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function makeTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'jira-att-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('sanitizes filenames, infers/validates MIME types, and decodes strict base64', () => {
    expect(sanitizeAttachmentFilename('report.log')).toBe('report.log');
    expect(() => sanitizeAttachmentFilename('')).toThrow(/1\.\.255/);
    expect(() => sanitizeAttachmentFilename('../secret.txt')).toThrow(/path separators/);
    expect(() => sanitizeAttachmentFilename('a/b.png')).toThrow(/path separators/);
    expect(() => sanitizeAttachmentFilename('a\\b.png')).toThrow(/path separators/);
    expect(() => sanitizeAttachmentFilename('bad\nname.txt')).toThrow(/control characters/);

    expect(inferAttachmentMimeType('shot.PNG')).toBe('image/png');
    expect(inferAttachmentMimeType('trace.log')).toBe('text/plain');
    expect(inferAttachmentMimeType('unknown.bin')).toBe('application/octet-stream');

    expect(validateMimeType('Image/PNG')).toBe('image/png');
    expect(() => validateMimeType('text/plain; charset=utf-8')).toThrow(/Invalid attachment mimeType/);

    expect(assertValidAttachmentId('10001')).toBe('10001');
    expect(() => assertValidAttachmentId('')).toThrow(/attachmentId/);
    expect(() => assertValidAttachmentId('../10001')).toThrow(/attachmentId/);

    const bytes = decodeAttachmentBase64(Buffer.from('hello jira').toString('base64'), 1024);
    expect(Buffer.from(bytes).toString('utf8')).toBe('hello jira');
    expect(() => decodeAttachmentBase64('not-valid-b64!!!', 1024)).toThrow(/not valid base64/);
    expect(() => decodeAttachmentBase64(Buffer.from('123456').toString('base64'), 4)).toThrow(
      /exceeds maximum size/,
    );
  });

  it('appends wiki attachment references for images and files without duplicating existing refs', () => {
    const uploaded = [
      {
        id: '1',
        filename: 'shot.png',
        size: 100,
        mimeType: 'image/png',
        created: '2026-01-01',
        content: 'https://jira.example.com/secure/attachment/1/shot.png',
      },
      {
        id: '2',
        filename: 'error.log',
        size: 200,
        mimeType: 'text/plain',
        created: '2026-01-01',
        content: 'https://jira.example.com/secure/attachment/2/error.log',
      },
    ];

    expect(appendAttachmentReferences('已复现问题', uploaded, true)).toBe(
      '已复现问题\n\n!shot.png!\n[^error.log]',
    );
    expect(appendAttachmentReferences('见 !shot.png! 详情', uploaded, true)).toBe(
      '见 !shot.png! 详情\n\n[^error.log]',
    );
    expect(appendAttachmentReferences('已复现问题', uploaded, false)).toBe('已复现问题');
  });

  it('validates filePath existence, regular file, size limits, allowedFileRoots and disallowLocalFilePaths', async () => {
    const dir = await makeTempDir();
    const otherDir = await makeTempDir();
    const fileA = join(dir, 'trace.log');
    const fileOutside = join(otherDir, 'outside.txt');
    await writeFile(fileA, 'log-line-1', 'utf8');
    await writeFile(fileOutside, 'nope', 'utf8');

    const ok = await prepareAttachments([{ filePath: fileA }], { allowedFileRoots: [dir] });
    expect(ok).toHaveLength(1);
    expect(ok[0].filename).toBe('trace.log');
    expect(ok[0].mimeType).toBe('text/plain');
    expect(Buffer.from(ok[0].data).toString('utf8')).toBe('log-line-1');

    // Directory path rejected
    await expect(prepareAttachments([{ filePath: dir }])).rejects.toMatchObject({
      code: 'validation',
    });

    // Missing file rejected
    await expect(
      prepareAttachments([{ filePath: join(dir, 'missing.txt') }]),
    ).rejects.toMatchObject({ code: 'validation' });

    // Outside allowedFileRoots rejected
    await expect(
      prepareAttachments([{ filePath: fileOutside }], { allowedFileRoots: [dir] }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Oversized file rejected
    await expect(
      prepareAttachments([{ filePath: fileA }], { maxFileBytes: 4 }),
    ).rejects.toMatchObject({ code: 'validation' });

    // Remote mode disallowLocalFilePaths rejects filePath but accepts contentBase64
    await expect(
      prepareAttachments([{ filePath: fileA }], { disallowLocalFilePaths: true }),
    ).rejects.toMatchObject({ code: 'validation' });

    const b64Ok = await prepareAttachments(
      [{ contentBase64: Buffer.from('ok').toString('base64'), filename: 'a.txt' }],
      { disallowLocalFilePaths: true },
    );
    expect(b64Ok[0].filename).toBe('a.txt');
  });
});

describe('jira_issue_attachment (add/list/delete) & combined attachments on comment / transition', () => {
  it('uploads multipart attachments via action="add" (and default omitted action) and maps HTTP 413 to validation', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      expect(String(url)).toBe('https://jira.example.com/rest/api/2/issue/PROJ-1/attachments');
      expect(init?.method).toBe('POST');
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer pat-secret');
      expect(headers['X-Atlassian-Token']).toBe('no-check');
      expect(headers['Content-Type']).toBeUndefined();
      expect(init?.body).toBeInstanceOf(FormData);
      const files = (init!.body as FormData).getAll('file');
      expect(files).toHaveLength(1);
      return jsonResponse([
        {
          id: '10001',
          filename: 'note.txt',
          size: 5,
          mimeType: 'text/plain',
          created: '2026-12-31T10:00:00.000+0800',
          content: '/secure/attachment/10001/note.txt',
        },
      ]);
    });

    const core = createJiraCore({ fetch: fetchMock });
    // Default omitted action -> 'add'
    const res = await core.tools.get('jira_issue_attachment')!.execute(
      {
        key: 'PROJ-1',
        attachments: [
          { contentBase64: Buffer.from('hello').toString('base64'), filename: 'note.txt' },
        ],
      },
      CTX,
    );
    expect(res).toEqual({
      ok: true,
      value: [
        {
          id: '10001',
          filename: 'note.txt',
          size: 5,
          mimeType: 'text/plain',
          created: '2026-12-31T10:00:00.000+0800',
          content: 'https://jira.example.com/secure/attachment/10001/note.txt',
        },
      ],
    });

    // Explicit action: 'add'
    const explicitAdd = await core.tools.get('jira_issue_attachment')!.execute(
      {
        action: 'add',
        key: 'PROJ-1',
        attachments: [
          { contentBase64: Buffer.from('hello').toString('base64'), filename: 'note.txt' },
        ],
      },
      CTX,
    );
    expect(explicitAdd.ok).toBe(true);

    // HTTP 413 -> validation
    const core413 = createJiraCore({
      fetch: vi.fn<FetchLike>(async () => new Response('too large', { status: 413 })),
    });
    const res413 = await core413.tools.get('jira_issue_attachment')!.execute(
      {
        action: 'add',
        key: 'PROJ-1',
        attachments: [
          { contentBase64: Buffer.from('hello').toString('base64'), filename: 'big.zip' },
        ],
      },
      CTX,
    );
    expect(res413).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation', detail: { status: 413 } }),
    });
  });

  it('lists and deletes issue attachments via jira_issue_attachment action="list" / "delete" and rejects conflicting params', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      if (u === 'https://jira.example.com/rest/api/2/issue/PROJ-1?fields=attachment' && init?.method === 'GET') {
        return jsonResponse({
          key: 'PROJ-1',
          fields: {
            attachment: [
              {
                id: '10001',
                filename: 'spec.pdf',
                size: 1024,
                mimeType: 'application/pdf',
                created: '2026-12-31T10:00:00.000+0800',
                content: '/secure/attachment/10001/spec.pdf',
              },
            ],
          },
        });
      }
      if (u === 'https://jira.example.com/rest/api/2/attachment/10001' && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${init?.method} ${u}`);
    });

    const core = createJiraCore({ fetch: fetchMock });
    const tool = core.tools.get('jira_issue_attachment')!;

    const listRes = await tool.execute({ action: 'list', key: 'PROJ-1' }, CTX);
    expect(listRes).toEqual({
      ok: true,
      value: [
        {
          id: '10001',
          filename: 'spec.pdf',
          size: 1024,
          mimeType: 'application/pdf',
          created: '2026-12-31T10:00:00.000+0800',
          content: 'https://jira.example.com/secure/attachment/10001/spec.pdf',
        },
      ],
    });

    const delRes = await tool.execute({ action: 'delete', attachmentId: '10001' }, CTX);
    expect(delRes).toEqual({
      ok: true,
      value: { deleted: true, attachmentId: '10001' },
    });

    // Conflicting / missing params rejected with validation and 0 extra HTTP calls
    expect(
      await tool.execute({ action: 'list', key: 'PROJ-1', attachmentId: '10001' }, CTX),
    ).toEqual({ ok: false, error: expect.objectContaining({ code: 'validation' }) });
    expect(
      await tool.execute(
        {
          key: 'PROJ-1',
          attachmentId: '10001',
          attachments: [{ contentBase64: Buffer.from('a').toString('base64'), filename: 'a.txt' }],
        },
        CTX,
      ),
    ).toEqual({ ok: false, error: expect.objectContaining({ code: 'validation' }) });
    expect(await tool.execute({ action: 'delete', key: 'PROJ-1' }, CTX)).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('supports single-call jira_add_comment with attachments, auto wiki refs, and partial-success error details', async () => {
    const calls: string[] = [];
    let postedBody = '';
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      calls.push(u);
      if (u.endsWith('/attachments')) {
        return jsonResponse([
          {
            id: '201',
            filename: 'shot.png',
            size: 10,
            mimeType: 'image/png',
            created: '2026-12-31T10:00:00.000+0800',
            content: 'https://jira.example.com/secure/attachment/201/shot.png',
          },
        ]);
      }
      if (u.endsWith('/comment')) {
        postedBody = JSON.parse(String(init?.body)).body;
        return jsonResponse({
          id: 'c-99',
          body: postedBody,
          created: '2026-12-31T10:01:00.000+0800',
          updated: '2026-12-31T10:01:00.000+0800',
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const core = createJiraCore({ fetch: fetchMock });
    const okRes = await core.tools.get('jira_add_comment')!.execute(
      {
        key: 'PROJ-2',
        body: '修复验证截图如下',
        attachments: [
          { contentBase64: Buffer.from('png').toString('base64'), filename: 'shot.png' },
        ],
      },
      CTX,
    );
    expect(okRes.ok).toBe(true);
    expect(postedBody).toBe('修复验证截图如下\n\n!shot.png!');
    expect(calls).toEqual([
      'https://jira.example.com/rest/api/2/issue/PROJ-2/attachments',
      'https://jira.example.com/rest/api/2/issue/PROJ-2/comment',
    ]);
    if (okRes.ok) {
      expect(okRes.value).toMatchObject({
        id: 'c-99',
        uploadedAttachments: [expect.objectContaining({ id: '201', filename: 'shot.png' })],
      });
    }

    // Partial success: attachment upload succeeds, comment POST fails -> detail includes uploadedAttachments
    const failCommentCore = createJiraCore({
      fetch: vi.fn<FetchLike>(async (url) => {
        if (String(url).endsWith('/attachments')) {
          return jsonResponse([
            {
              id: '202',
              filename: 'err.log',
              size: 12,
              mimeType: 'text/plain',
              created: '2026-12-31T10:00:00.000+0800',
              content: 'https://jira.example.com/secure/attachment/202/err.log',
            },
          ]);
        }
        return new Response('forbidden', { status: 403 });
      }),
    });
    const partialRes = await failCommentCore.tools.get('jira_add_comment')!.execute(
      {
        key: 'PROJ-2',
        body: '附上日志',
        attachments: [
          { contentBase64: Buffer.from('err').toString('base64'), filename: 'err.log' },
        ],
      },
      CTX,
    );
    expect(partialRes).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'forbidden',
        detail: expect.objectContaining({
          partialSuccess: true,
          uploadedAttachments: [expect.objectContaining({ id: '202', filename: 'err.log' })],
        }),
      }),
    });
  });

  it('validates transition BEFORE uploading attachments and supports combined screenless transition + comment + attachments', async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      calls.push({ url: u, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      if (u.includes('/transitions?expand=transitions.fields')) {
        return jsonResponse({
          transitions: [
            {
              id: '31',
              name: 'Resolve',
              to: { id: '5', name: 'Resolved', statusCategory: { key: 'done' } },
              hasScreen: false,
              fields: {},
            },
          ],
        });
      }
      if (u.endsWith('/attachments')) {
        return jsonResponse([
          {
            id: '301',
            filename: 'verify.log',
            size: 8,
            mimeType: 'text/plain',
            created: '2026-12-31T10:00:00.000+0800',
            content: 'https://jira.example.com/secure/attachment/301/verify.log',
          },
        ]);
      }
      if (u.endsWith('/transitions')) {
        return new Response(null, { status: 204 });
      }
      if (u.endsWith('/comment')) {
        return jsonResponse({
          id: 'c-100',
          body: JSON.parse(String(init?.body)).body,
          created: '2026-12-31T10:02:00.000+0800',
          updated: '2026-12-31T10:02:00.000+0800',
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const core = createJiraCore({ fetch: fetchMock });

    // Invalid transitionId -> fails BEFORE uploading any attachment
    const badRes = await core.tools.get('jira_transition_issue')!.execute(
      {
        key: 'PROJ-3',
        transitionId: '999',
        attachments: [
          { contentBase64: Buffer.from('x').toString('base64'), filename: 'verify.log' },
        ],
      },
      CTX,
    );
    expect(badRes).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(calls.some((c) => c.url.endsWith('/attachments'))).toBe(false);

    // Valid screenless transition + comment + attachment -> validates -> uploads -> transitions -> posts comment with ref
    calls.length = 0;
    const okRes = await core.tools.get('jira_transition_issue')!.execute(
      {
        key: 'PROJ-3',
        transitionId: '31',
        comment: '回归验证通过',
        attachments: [
          { contentBase64: Buffer.from('ok').toString('base64'), filename: 'verify.log' },
        ],
      },
      CTX,
    );
    expect(okRes).toEqual({
      ok: true,
      value: {
        uploadedAttachments: [expect.objectContaining({ id: '301', filename: 'verify.log' })],
      },
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://jira.example.com/rest/api/2/issue/PROJ-3/transitions?expand=transitions.fields',
      'https://jira.example.com/rest/api/2/issue/PROJ-3/attachments',
      'https://jira.example.com/rest/api/2/issue/PROJ-3/transitions',
      'https://jira.example.com/rest/api/2/issue/PROJ-3/comment',
    ]);
    expect(calls[3].body).toEqual({ body: '回归验证通过\n\n[^verify.log]' });
  });
});
