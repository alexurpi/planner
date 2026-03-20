const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../src/renderer');

describe('renderer', () => {
  describe('constants', () => {
    it('should have correct screen dimensions', () => {
      assert.equal(SCREEN_WIDTH, 1024);
      assert.equal(SCREEN_HEIGHT, 758);
    });
  });

  describe('buildStubData', () => {
    it('should return an object with all required fields', () => {
      const data = buildStubData();
      assert.ok(data.date);
      assert.ok(data.dayLabel);
      assert.equal(data.battery, null);
      assert.ok(data.lastSync);
      assert.ok(Array.isArray(data.calendar));
      assert.deepEqual(data.meals, {});
      assert.deepEqual(data.nextEvents, []);
    });

    it('should return date in YYYY-MM-DD format', () => {
      const data = buildStubData();
      assert.match(data.date, /^\d{4}-\d{2}-\d{2}$/);
    });

    it('should return 7 calendar days (Mon-Sun)', () => {
      const data = buildStubData();
      assert.equal(data.calendar.length, 7);
    });

    it('should mark exactly one day as today', () => {
      const data = buildStubData();
      const todayEntries = data.calendar.filter((d) => d.isToday);
      assert.equal(todayEntries.length, 1);
    });

    it('should start the week on Monday', () => {
      const data = buildStubData();
      assert.equal(data.calendar[0].dayShort, 'LUN');
    });

    it('should end the week on Sunday', () => {
      const data = buildStubData();
      assert.equal(data.calendar[6].dayShort, 'DOM');
    });

    it('should have empty events for each day', () => {
      const data = buildStubData();
      data.calendar.forEach((day) => {
        assert.ok(Array.isArray(day.events));
        assert.equal(day.events.length, 0);
      });
    });

    it('should include dayShort and date for each calendar entry', () => {
      const data = buildStubData();
      data.calendar.forEach((day) => {
        assert.ok(day.dayShort);
        assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(typeof day.isToday, 'boolean');
      });
    });

    it('should format lastSync as HH:MM', () => {
      const data = buildStubData();
      assert.match(data.lastSync, /^\d{2}:\d{2}$/);
    });
  });

  describe('getScreenPng (before init)', () => {
    it('should return null before any render', () => {
      _resetState();
      assert.equal(getScreenPng(), null);
    });
  });

  describe('renderScreen (not initialized)', () => {
    it('should throw if renderer not initialized', async () => {
      _resetState();
      await assert.rejects(() => renderScreen(), {
        message: 'Renderer not initialized',
      });
    });
  });

  describe('renderScreen (with Puppeteer)', () => {
    before(async () => {
      await initRenderer();
    });

    after(async () => {
      await closeRenderer();
    });

    beforeEach(() => {
      _resetState();
    });

    it('should render a PNG buffer', async () => {
      const png = await renderScreen();
      assert.ok(Buffer.isBuffer(png));
      assert.ok(png.length > 0);
    });

    it('should return a valid PNG (magic bytes)', async () => {
      const png = await renderScreen();
      // PNG magic: 137 80 78 71 13 10 26 10
      assert.equal(png[0], 137);
      assert.equal(png[1], 80); // P
      assert.equal(png[2], 78); // N
      assert.equal(png[3], 71); // G
    });

    it('should cache the PNG via getScreenPng', async () => {
      const png = await renderScreen();
      const cached = getScreenPng();
      assert.equal(png, cached);
    });

    it('should return cached PNG when data unchanged', async () => {
      const testData = buildStubData();
      const first = await renderScreen(testData);
      const second = await renderScreen(testData);
      assert.equal(first, second);
    });

    it('should re-render when data changes', async () => {
      const data1 = buildStubData();
      const png1 = await renderScreen(data1);

      const data2 = { ...data1, battery: 42 };
      const png2 = await renderScreen(data2);

      // Different data should produce different render
      assert.notEqual(png1, png2);
    });

    it('should accept custom data', async () => {
      const customData = {
        date: '2026-01-01',
        dayLabel: 'JUE 1 de Enero',
        battery: 100,
        lastSync: '12:00',
        calendar: [],
        meals: {},
        nextEvents: [],
      };
      const png = await renderScreen(customData);
      assert.ok(Buffer.isBuffer(png));
      assert.ok(png.length > 0);
    });

    it('should use stub data when no data provided', async () => {
      const png = await renderScreen();
      assert.ok(Buffer.isBuffer(png));
    });

    it('should write PNG to /tmp/screen.png', async () => {
      const fs = require('fs');
      await renderScreen();
      assert.ok(fs.existsSync('/tmp/screen.png'));
      const fileContent = fs.readFileSync('/tmp/screen.png');
      assert.ok(fileContent.length > 0);
    });
  });

  describe('renderScreen (error fallback)', () => {
    before(async () => {
      await initRenderer();
    });

    after(async () => {
      _setTemplatePath(_getDefaultTemplatePath());
      await closeRenderer();
    });

    it('should return cached PNG when render fails and cache exists', async () => {
      _resetState();
      _setTemplatePath(_getDefaultTemplatePath());

      // First render succeeds, populating the cache
      const goodPng = await renderScreen();
      assert.ok(Buffer.isBuffer(goodPng));

      // Break the template path to force page.goto to fail
      _setTemplatePath('/nonexistent/broken.html');

      // Render with different data so cache hash doesn't match
      const result = await renderScreen({ date: 'broken', broken: true });
      // Should return the previously cached PNG
      assert.equal(result, goodPng);
    });

    it('should throw when render fails and no cache exists', async () => {
      _resetState();
      _setTemplatePath('/nonexistent/broken.html');

      await assert.rejects(() => renderScreen({ date: 'fail', fail: true }), /Render failed|net::ERR_FILE_NOT_FOUND/);
    });
  });

  describe('closeRenderer', () => {
    it('should close browser and reset state', async () => {
      await initRenderer();
      await renderScreen();
      assert.ok(getScreenPng() !== null);

      await closeRenderer();
      assert.equal(getScreenPng(), null);

      // Should throw after close since browser is null
      await assert.rejects(() => renderScreen(), {
        message: 'Renderer not initialized',
      });

      // Re-init for potential further tests
    });
  });
});
