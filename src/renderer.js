const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs');

const SCREEN_WIDTH = 1024;
const SCREEN_HEIGHT = 758;
let templatePath = path.join(__dirname, 'screen', 'index.html');

let browser = null;
let cachedPng = null;
let lastDataHash = null;

async function initRenderer() {
  browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  console.log('[renderer] Browser launched');
}

async function closeRenderer() {
  if (browser) {
    await browser.close();
    browser = null;
  }
  cachedPng = null;
  lastDataHash = null;
}

function buildStubData() {
  const today = new Date();
  const dayNames = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  const dateStr = today.toISOString().slice(0, 10);
  const dayLabel = `${dayNames[today.getDay()]} ${today.getDate()} de ${monthNames[today.getMonth()]}`;

  // Build a week (Mon-Sun) around today
  const dayOfWeek = (today.getDay() + 6) % 7; // Mon=0
  const monday = new Date(today);
  monday.setDate(today.getDate() - dayOfWeek);

  const calendar = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const dStr = d.toISOString().slice(0, 10);
    calendar.push({
      date: dStr,
      dayShort: dayNames[d.getDay()],
      isToday: dStr === dateStr,
      events: [],
    });
  }

  return {
    date: dateStr,
    dayLabel,
    battery: null,
    lastSync: today.toTimeString().slice(0, 5),
    calendar,
    meals: {},
    nextEvents: [],
  };
}

async function renderScreen(data) {
  if (!browser) throw new Error('Renderer not initialized');

  const screenData = data || buildStubData();
  const dataJson = JSON.stringify(screenData);

  // Skip render if data hasn't changed
  if (dataJson === lastDataHash && cachedPng) {
    console.log('[renderer] Data unchanged, using cached PNG');
    return cachedPng;
  }

  const page = await browser.newPage();
  try {
    await page.setViewport({ width: SCREEN_WIDTH, height: SCREEN_HEIGHT });

    const templateUrl = `file://${templatePath}`;
    await page.goto(templateUrl, { waitUntil: 'networkidle0', timeout: 10000 });

    // Inject data
    await page.evaluate((d) => {
      window.__DATA__ = JSON.parse(d);
      if (typeof window.render === 'function') window.render();
    }, dataJson);

    // Small delay for rendering
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));

    const png = await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: SCREEN_WIDTH, height: SCREEN_HEIGHT },
    });

    cachedPng = png;
    lastDataHash = dataJson;

    // Save to /tmp for inspection
    fs.writeFileSync('/tmp/screen.png', png);
    console.log('[renderer] Screen rendered (%d bytes)', png.length);

    return png;
  } catch (err) {
    console.error('[renderer] Render failed:', err.message);
    if (cachedPng) {
      console.log('[renderer] Serving previous cached PNG');
      return cachedPng;
    }
    throw err;
  } finally {
    await page.close();
  }
}

function getScreenPng() {
  return cachedPng;
}

function _resetState() {
  cachedPng = null;
  lastDataHash = null;
}

function _setTemplatePath(p) {
  templatePath = p;
}

function _getDefaultTemplatePath() {
  return path.join(__dirname, 'screen', 'index.html');
}

module.exports = {
  initRenderer,
  closeRenderer,
  renderScreen,
  getScreenPng,
  buildStubData,
  _resetState,
  _setTemplatePath,
  _getDefaultTemplatePath,
  SCREEN_WIDTH,
  SCREEN_HEIGHT,
};
