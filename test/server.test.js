const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createServer } = require('../src/server');
const {
  initRenderer,
  closeRenderer,
  renderScreen,
  getScreenPng,
  _resetState,
} = require('../src/renderer');

function request(server, method, path, body) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const options = {
      hostname: '127.0.0.1',
      port: addr.port,
      path,
      method,
      headers: {},
    };
    if (body) {
      const bodyStr = JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    const req = http.request(options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: buf,
          text: () => buf.toString('utf-8'),
          json: () => JSON.parse(buf.toString('utf-8')),
        });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('server', () => {
  let httpServer;

  before(async () => {
    await initRenderer();
    const result = createServer();
    httpServer = result.httpServer;
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  });

  after(async () => {
    await new Promise((resolve) => httpServer.close(resolve));
    await closeRenderer();
  });

  describe('GET /screen.png', () => {
    it('should return 503 when no PNG is cached', async () => {
      _resetState();
      const res = await request(httpServer, 'GET', '/screen.png');
      assert.equal(res.status, 503);
    });

    it('should return PNG with correct headers after render', async () => {
      _resetState();
      await renderScreen();
      const res = await request(httpServer, 'GET', '/screen.png');
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'image/png');
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.ok(res.body.length > 0);
    });

    it('should return valid PNG data', async () => {
      _resetState();
      await renderScreen();
      const res = await request(httpServer, 'GET', '/screen.png');
      // PNG magic bytes
      assert.equal(res.body[0], 137);
      assert.equal(res.body[1], 80);
      assert.equal(res.body[2], 78);
      assert.equal(res.body[3], 71);
    });
  });

  describe('GET /screen/preview', () => {
    it('should return HTML preview page', async () => {
      const res = await request(httpServer, 'GET', '/screen/preview');
      assert.equal(res.status, 200);
      const html = res.text();
      assert.ok(html.includes('FridgeBoard Preview'));
      assert.ok(html.includes('/screen.png'));
      assert.ok(html.includes('<img'));
    });

    it('should include auto-refresh script', async () => {
      const res = await request(httpServer, 'GET', '/screen/preview');
      const html = res.text();
      assert.ok(html.includes('setInterval'));
    });
  });

  describe('POST /api/refresh', () => {
    it('should trigger a re-render and return ok', async () => {
      const res = await request(httpServer, 'POST', '/api/refresh');
      assert.equal(res.status, 200);
      const json = res.json();
      assert.deepEqual(json, { ok: true });
    });

    it('should update the cached PNG', async () => {
      _resetState();
      assert.equal(getScreenPng(), null);
      await request(httpServer, 'POST', '/api/refresh');
      assert.ok(getScreenPng() !== null);
    });
  });

  describe('static files (public/)', () => {
    it('should serve public/index.html at /', async () => {
      const res = await request(httpServer, 'GET', '/');
      assert.equal(res.status, 200);
      const html = res.text();
      assert.ok(html.includes('FridgeBoard'));
    });
  });

  describe('POST /api/refresh (error path)', () => {
    it('should return 500 when renderer fails', async () => {
      // Close renderer to force failure
      await closeRenderer();
      const res = await request(httpServer, 'POST', '/api/refresh');
      assert.equal(res.status, 500);
      const json = res.json();
      assert.ok(json.error);

      // Re-init renderer for remaining tests
      await initRenderer();
    });
  });

  describe('unknown routes', () => {
    it('should return 404 for unknown API routes', async () => {
      const res = await request(httpServer, 'GET', '/api/nonexistent');
      assert.equal(res.status, 404);
    });
  });
});
