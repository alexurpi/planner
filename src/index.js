require('dotenv').config();

const { createServer } = require('./server');
const { initRenderer, renderScreen } = require('./renderer');

const PORT = parseInt(process.env.SERVER_PORT, 10) || 3000;
const HOST = process.env.SERVER_HOST || '0.0.0.0';

async function main() {
  await initRenderer();
  console.log('[main] Puppeteer renderer ready');

  // Initial render with stub data
  await renderScreen();
  console.log('[main] Initial screen rendered');

  const { httpServer } = createServer();

  httpServer.listen(PORT, HOST, () => {
    console.log(`[main] FridgeBoard running on http://${HOST}:${PORT}`);
    console.log(`[main]   Screen PNG:  http://localhost:${PORT}/screen.png`);
    console.log(`[main]   Preview:     http://localhost:${PORT}/screen/preview`);
  });
}

main().catch((err) => {
  console.error('[main] Fatal error:', err);
  process.exit(1);
});
