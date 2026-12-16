import assert from 'node:assert';
import test, { describe, before, after } from 'node:test';
import http from 'node:http';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';

// next@14 không khai báo "exports" map nên ESM không resolve được 'next/server' (thiếu .js).
// Hook này chỉ áp dụng trong tiến trình test để import trực tiếp route.ts thật.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context);
    }
    return nextResolve(specifier, context);
  },
});

const { NextRequest } = await import('next/server.js');
const route = await import('../app/api/[...proxy]/route.ts');

const BINARY_PAYLOAD = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80, 0x81, 0x0a, 0x0d, 0x00, 0xc3, 0x28]);
const JSON_PAYLOAD = { success: true, data: { name: 'Sửa iPhone 15 Pro Max', items: Array.from({ length: 50 }, (_, i) => i) } };

let server;
let baseUrl;
let lastRequest = null;
let releaseStream = null;

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

before(async () => {
  server = http.createServer(async (req, res) => {
    const body = await readBody(req);
    lastRequest = { method: req.method, url: req.url, headers: req.headers, body };
    const path = req.url.split('?')[0];

    switch (path) {
      case '/api/v1/json-gzip': {
        const gz = zlib.gzipSync(Buffer.from(JSON.stringify(JSON_PAYLOAD)));
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Encoding': 'gzip',
          'Content-Length': String(gz.length),
          'Cache-Control': 'private, max-age=60',
          ETag: '"abc123"',
          'X-Custom-Header': 'keep-me',
          Connection: 'keep-alive',
          'Keep-Alive': 'timeout=5',
        });
        return res.end(gz);
      }
      case '/api/v1/no-content':
        res.writeHead(204, { 'X-Deleted': '1' });
        return res.end();
      case '/api/v1/not-modified':
        res.writeHead(304, { ETag: '"abc123"' });
        return res.end();
      case '/api/v1/export.xlsx':
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="bao-cao.xlsx"',
          'Content-Length': String(BINARY_PAYLOAD.length),
        });
        return res.end(BINARY_PAYLOAD);
      case '/api/v1/login':
        res.setHeader('Set-Cookie', [
          'podscare_session_token=abc; Path=/; HttpOnly',
          'XSRF-TOKEN=xyz; Path=/; SameSite=Lax',
        ]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true }));
      case '/api/v1/validation':
        res.writeHead(422, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ message: 'Invalid', errors: { phone: ['Bắt buộc'] } }));
      case '/api/v1/unauth':
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ message: 'Unauthenticated.' }));
      case '/api/v1/html-error':
        res.writeHead(500, { 'Content-Type': 'text/html; charset=UTF-8' });
        return res.end('<html><body>Server Error</body></html>');
      case '/api/v1/plain-json':
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(JSON.stringify({ ok: 1 }));
      case '/api/v1/empty-200':
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '0' });
        return res.end();
      case '/api/v1/echo':
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ received: body.length }));
      case '/api/v1/slow-stream':
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write('{"chunk":1}\n');
        releaseStream = () => res.end('{"chunk":2}\n');
        return;
      default:
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ message: 'Not found' }));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  process.env.BACKEND_INTERNAL_URL = baseUrl;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
});

function call(method, proxyPath, { headers = {}, body, search = '' } = {}) {
  const req = new NextRequest(`http://localhost:3000/api/${proxyPath}${search}`, {
    method,
    headers,
    body,
    duplex: body ? 'half' : undefined,
  });
  const handler = route[method];
  return handler(req, { params: { proxy: proxyPath.split('/') } });
}

describe('Wave 0: Next.js proxy stream / pass-through raw response body', () => {
  test('JSON gzip upstream: body byte-identical, strip content-encoding/length/hop-by-hop, keep Cache-Control/ETag/custom', async () => {
    const res = await call('GET', 'v1/json-gzip', { search: '?page=2', headers: { 'accept-encoding': 'gzip' } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.clone().json(), JSON_PAYLOAD);
    assert.strictEqual(await res.text(), JSON.stringify(JSON_PAYLOAD));
    assert.strictEqual(res.headers.get('content-encoding'), null);
    assert.strictEqual(res.headers.get('content-length'), null);
    assert.strictEqual(res.headers.get('connection'), null);
    assert.strictEqual(res.headers.get('keep-alive'), null);
    assert.strictEqual(res.headers.get('cache-control'), 'private, max-age=60');
    assert.strictEqual(res.headers.get('etag'), '"abc123"');
    assert.strictEqual(res.headers.get('x-custom-header'), 'keep-me');
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.strictEqual(lastRequest.url, '/api/v1/json-gzip?page=2');
  });

  test('204 No Content và 304 Not Modified trả null body, không crash', async () => {
    const r204 = await call('DELETE', 'v1/no-content');
    assert.strictEqual(r204.status, 204);
    assert.strictEqual(r204.body, null);
    assert.strictEqual(r204.headers.get('x-deleted'), '1');

    const r304 = await call('GET', 'v1/not-modified');
    assert.strictEqual(r304.status, 304);
    assert.strictEqual(r304.body, null);
    assert.strictEqual(r304.headers.get('etag'), '"abc123"');
  });

  test('Binary (Excel) + Content-Disposition được pass-through nguyên byte', async () => {
    const res = await call('GET', 'v1/export.xlsx');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-disposition'), 'attachment; filename="bao-cao.xlsx"');
    assert.strictEqual(
      res.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.equals(BINARY_PAYLOAD), `binary mismatch: ${buf.toString('hex')}`);
  });

  test('Nhiều Set-Cookie được giữ riêng biệt', async () => {
    const res = await call('POST', 'v1/login', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone: '0900000000' }),
    });
    assert.deepStrictEqual(res.headers.getSetCookie(), [
      'podscare_session_token=abc; Path=/; HttpOnly',
      'XSRF-TOKEN=xyz; Path=/; SameSite=Lax',
    ]);
    assert.deepStrictEqual(await res.json(), { success: true });
  });

  test('401 / 422 JSON giữ nguyên status và body', async () => {
    const r422 = await call('POST', 'v1/validation', { body: '{}', headers: { 'content-type': 'application/json' } });
    assert.strictEqual(r422.status, 422);
    assert.deepStrictEqual(await r422.json(), { message: 'Invalid', errors: { phone: ['Bắt buộc'] } });

    const r401 = await call('GET', 'v1/unauth');
    assert.strictEqual(r401.status, 401);
    assert.deepStrictEqual(await r401.json(), { message: 'Unauthenticated.' });
  });

  test('HTML 500 / text/plain vẫn được chuẩn hoá JSON như hành vi cũ', async () => {
    const r500 = await call('GET', 'v1/html-error');
    assert.strictEqual(r500.status, 500);
    assert.match(r500.headers.get('content-type'), /application\/json/);
    const html = '<html><body>Server Error</body></html>';
    assert.deepStrictEqual(await r500.json(), { success: false, message: html, raw: html });

    const rPlain = await call('GET', 'v1/plain-json');
    assert.deepStrictEqual(await rPlain.json(), { ok: 1 });
    assert.match(rPlain.headers.get('content-type'), /application\/json/);
  });

  test('200 với Content-Length: 0 trả null body', async () => {
    const res = await call('GET', 'v1/empty-200');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body, null);
  });

  test('Request multipart/form-data upload + Authorization từ cookie được forward nguyên vẹn', async () => {
    const fd = new FormData();
    fd.append('note', 'Màn hình vỡ');
    fd.append('file', new Blob([BINARY_PAYLOAD], { type: 'image/jpeg' }), 'anh.jpg');
    const encoded = new Response(fd);
    const contentType = encoded.headers.get('content-type');
    const bytes = Buffer.from(await encoded.arrayBuffer());

    const res = await call('POST', 'v1/echo', {
      headers: { 'content-type': contentType, cookie: 'podscare_session_token=cookie_tok' },
      body: bytes,
    });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { received: bytes.length });
    assert.strictEqual(lastRequest.headers['content-type'], contentType);
    assert.ok(lastRequest.body.equals(bytes), 'multipart body phải giống từng byte');
    assert.strictEqual(lastRequest.headers.authorization, 'Bearer cookie_tok');
    assert.strictEqual(lastRequest.headers.accept.includes('application/json') || lastRequest.headers.accept === '*/*', true);
  });

  test('Request body rỗng (POST không body) và PUT/PATCH JSON mặc định Content-Type', async () => {
    const rEmpty = await call('POST', 'v1/echo');
    assert.deepStrictEqual(await rEmpty.json(), { received: 0 });

    const rPut = await call('PUT', 'v1/echo', { body: Buffer.from('{"a":1}') });
    assert.deepStrictEqual(await rPut.json(), { received: 7 });
    assert.match(lastRequest.headers['content-type'], /json|text\/plain/);

    const rPatch = await call('PATCH', 'v1/echo', { body: '{"b":2}', headers: { authorization: 'Bearer hdr' } });
    assert.deepStrictEqual(await rPatch.json(), { received: 7 });
    assert.strictEqual(lastRequest.headers.authorization, 'Bearer hdr');
  });

  test('Response được stream: nhận chunk đầu trước khi upstream kết thúc', async () => {
    const res = await call('GET', 'v1/slow-stream');
    assert.strictEqual(res.status, 200);
    const reader = res.body.getReader();
    const first = await Promise.race([
      reader.read(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Proxy đang buffer toàn bộ body')), 2000)),
    ]);
    assert.strictEqual(new TextDecoder().decode(first.value), '{"chunk":1}\n');
    releaseStream();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += new TextDecoder().decode(value);
    }
    assert.strictEqual(rest, '{"chunk":2}\n');
  });

  test('Lỗi mạng trả 502 JSON với error_code chi tiết', async () => {
    // Lấy 1 cổng ephemeral rồi đóng lại để đảm bảo ECONNREFUSED (cổng 1 là "bad port" của fetch spec).
    const tmp = http.createServer();
    await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
    const closedPort = tmp.address().port;
    await new Promise((r) => tmp.close(r));
    const prev = process.env.BACKEND_INTERNAL_URL;
    process.env.BACKEND_INTERNAL_URL = `http://127.0.0.1:${closedPort}`;
    const origError = console.error;
    console.error = () => {};
    try {
      const res = await call('GET', 'v1/anything');
      assert.strictEqual(res.status, 502);
      const json = await res.json();
      assert.strictEqual(json.success, false);
      assert.strictEqual(json.error_code, 'ECONNREFUSED');
      assert.strictEqual(json.target_url, `http://127.0.0.1:${closedPort}/api/v1/anything`);
    } finally {
      console.error = origError;
      process.env.BACKEND_INTERNAL_URL = prev;
    }
  });
});
