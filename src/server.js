const express = require('express');
const http = require('http');
const path = require('path');
const renderer = require('./renderer');

function createServer() {
  const app = express();
  app.use(express.json());

  // Serve Web UI
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // GET /screen.png — current rendered PNG
  app.get('/screen.png', (req, res) => {
    const png = renderer.getScreenPng();
    if (!png) {
      return res.status(503).send('Screen not rendered yet');
    }
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'no-store');
    res.send(png);
  });

  // GET /screen/preview — browser preview
  app.get('/screen/preview', (req, res) => {
    res.send(`<!DOCTYPE html>
<html>
<head>
  <title>FridgeBoard Preview</title>
  <style>
    body { margin: 0; background: #222; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    img { border: 2px solid #444; }
  </style>
</head>
<body>
  <img src="/screen.png" width="1024" height="758" alt="FridgeBoard Screen" />
  <script>setInterval(() => { document.querySelector('img').src = '/screen.png?' + Date.now(); }, 5000);</script>
</body>
</html>`);
  });

  // POST /api/refresh — force re-render
  app.post('/api/refresh', async (req, res) => {
    try {
      await renderer.renderScreen();
      res.json({ ok: true });
    } catch (err) {
      console.error('[server] Refresh error:', err);
      res.status(500).json({ error: 'Render failed' });
    }
  });

  const httpServer = http.createServer(app);

  return { app, httpServer };
}

module.exports = { createServer };
