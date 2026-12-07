// Shared headless-browser launcher for the dev tools (screenshots, smoke tests).
// It looks for a browser in this order:
//   1. CHROME_PATH / PUPPETEER_EXECUTABLE_PATH (any Chromium or Chrome binary)
//   2. the Chromium binary bundled with the @sparticuz/chromium npm package (optional, no download)
// On Linux the bundled build needs a few shared libraries that a bare container may not have; the
// first launch reports which ones are missing.
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN_DIR = join(ROOT, 'node_modules', '@sparticuz', 'chromium', 'bin');

async function bundled() {
  if (!existsSync(join(BIN_DIR, 'chromium.br'))) return null;
  // The package only unpacks its bundled shared libraries when it thinks it runs on Amazon Linux.
  process.env.AWS_LAMBDA_JS_RUNTIME ||= 'nodejs22.x';
  const { default: chromium, inflate } = await import('@sparticuz/chromium');
  chromium.setGraphicsMode = true; // extract bundled SwiftShader so WebGL2 works without a GPU
  if (existsSync(join(tmpdir(), 'chromium')) && !existsSync(join(tmpdir(), 'al2023'))) {
    await inflate(join(BIN_DIR, 'al2023.tar.br'));
  }
  return { executablePath: await chromium.executablePath(), args: chromium.args };
}

export async function launch({ width = 1280, height = 720 } = {}) {
  const custom = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  let browser;
  if (custom && existsSync(custom)) {
    browser = await puppeteer.launch({
      executablePath: custom,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', `--window-size=${width},${height}`],
      defaultViewport: { width, height, deviceScaleFactor: 1 },
      protocolTimeout: 900000,
    });
  } else {
    const b = await bundled();
    if (!b) throw new Error('No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary, or install the optional dependency @sparticuz/chromium.');
    try {
      browser = await puppeteer.launch({
        executablePath: b.executablePath,
        headless: true,
        args: [...b.args, '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--autoplay-policy=no-user-gesture-required', `--window-size=${width},${height}`],
        defaultViewport: { width, height, deviceScaleFactor: 1 },
        protocolTimeout: 900000,
      });
    } catch (err) {
      const hint = /error while loading shared libraries: ([^:]+):/.exec(String(err.message));
      throw new Error(
        hint
          ? `The bundled Chromium cannot start: ${hint[1]} is missing.\nInstall the library (on Debian/Ubuntu: sudo apt-get install -y libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2) or set CHROME_PATH to another Chrome/Chromium binary.`
          : `The bundled Chromium cannot start: ${err.message}`,
      );
    }
  }
  return browser;
}

export async function openPage(browser, url, { log = true, init = null } = {}) {
  const page = await browser.newPage();
  if (init) await page.evaluateOnNewDocument(init);
  await page.goto(url, { waitUntil: 'load' });
  const errors = [];
  page.on('console', (msg) => {
    const t = msg.type();
    if (t === 'error' || t === 'warn') {
      const text = msg.text();
      errors.push(`[${t}] ${text}`);
      if (log) console.log(`  console.${t}: ${text}`);
    } else if (log) {
      console.log(`  console.${t}: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`[pageerror] ${err.stack || err.message}`);
    if (log) console.log('  PAGEERROR:', err.stack || err.message);
  });
  page.on('requestfailed', (req) => {
    errors.push(`[requestfailed] ${req.url()}`);
    if (log) console.log('  REQUEST FAILED:', req.url());
  });
  return { page, errors };
}
