// Render the brand kit's raster exports into media-kit/png/ (committed, so the page builds
// without a browser). Re-run after a logo or a launch page's descriptor changes.
//
//   PW=<dir containing node_modules/playwright> [CHROME=<chromium binary>] \
//     node engine/dgtl-brand-kit/media-kit/render-pngs.cjs
//
// Writes transparent PNGs:
//   logo-white-gold-{600,1200,2400}w.png   the wordmark at three widths
//   spark-{256,512,1024}.png               the spark at three heights
//   lockup-<page>-{1x,2x}.png              each launch page's lockup at 1080-canvas size and 2x
// Lockups need Manrope from Google Fonts, so this needs network access.
const path = require('path'), fs = require('fs');
const { chromium } = require(path.join(process.env.PW || '', 'node_modules', 'playwright'));

const KIT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'png');
const svg = n => fs.readFileSync(path.join(KIT, 'assets/logos', n), 'utf8');
const dataUrl = s => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');
const pages = JSON.parse(fs.readFileSync(path.join(KIT, 'assets/social/pages.json'), 'utf8'))
  .pages.filter(p => p.status === 'launch' && p.descriptor);
const tokens = fs.readFileSync(path.join(KIT, 'assets/dgtl-tokens.css'), 'utf8');
const social = fs.readFileSync(path.join(KIT, 'assets/dgtl-social.css'), 'utf8');
const FONT = '<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage({ viewport: { width: 2600, height: 1400 } });
  const shot = async (html, name) => {
    await page.setContent('<!doctype html><html><head>' + FONT + '<style>' + tokens + social +
      'html,body{background:transparent!important;margin:0;padding:0}#t{display:inline-flex}</style></head><body>' +
      html + '</body></html>', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await (await page.$('#t')).screenshot({ path: path.join(OUT, name), omitBackground: true });
    console.log('wrote', name);
  };
  const word = dataUrl(svg('logo-white-gold.svg')), spark = dataUrl(svg('spark.svg'));
  for (const w of [600, 1200, 2400]) await shot(`<img id="t" src="${word}" style="width:${w}px;height:auto;display:block">`, `logo-white-gold-${w}w.png`);
  for (const h of [256, 512, 1024]) await shot(`<img id="t" src="${spark}" style="height:${h}px;width:auto;display:block">`, `spark-${h}.png`);
  for (const p of pages) for (const [scale, tag] of [[1, '1x'], [2, '2x']]) {
    await shot(`<div id="t" style="zoom:${scale}"><div class="sc-lockup"><img class="sc-lockup__mark" src="${word}" alt="DGTL">` +
      `<span class="sc-lockup__rule"></span><span class="sc-lockup__name">${p.descriptor}</span></div></div>`, `lockup-${p.id}-${tag}.png`);
  }
  const fonts = await page.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight));
  console.log('fonts loaded:', [...new Set(fonts)].join(', ') || 'NONE');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
