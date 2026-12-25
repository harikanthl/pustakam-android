/** The pages as they are in the built APK, in Chrome, with a stand-in for MainActivity's part.
 *  From the repo's root: node test/web.mjs <unzipped apk>/assets/web <books folder> [screenshots folder]
 *  With SLOW=1: as a slow tablet gets them. */
import { chromium } from 'playwright-core';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const [root, books, shots] = process.argv.slice(2);
const slow = !!process.env.SLOW;
const HOST = 'https://appassets.androidplatform.net';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const docs = readdirSync(books).filter((n) => /\.(pdf|epub)$/i.test(n)).map((name, i) => ({ id: i + 1, name, type: name.endsWith('pdf') ? 'application/pdf' : 'application/epub+zip', size: statSync(join(books, name)).size, path: `Books/${name}` }));
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1.5 });
const page = await ctx.newPage();
page.setDefaultTimeout(45_000);
const bad = [];
const ok = (n, v) => { console.log(v ? 'ok  ' : 'FAIL', n); if (!v) process.exitCode = 1; };
page.on('console', (m) => m.type() === 'error' && bad.push(m.text().slice(0, 200)));
page.on('pageerror', (e) => bad.push(String(e).slice(0, 200)));
await ctx.route('**/*', (route) => {
	const u = new URL(route.request().url());
	if (u.origin !== HOST) { bad.push('outside: ' + u); return route.abort(); }
	const doc = /^\/doc\/(\d+)$/.exec(u.pathname);
	const f = doc ? join(books, docs[doc[1] - 1].name) : [slow && join(root, '../slow', decodeURIComponent(u.pathname)), join(root, decodeURIComponent(u.pathname))].find((p) => p && existsSync(p)) ?? '';
	if (!existsSync(f)) { bad.push('missing: ' + u.pathname); return route.fulfill({ status: 404 }); }
	return route.fulfill({ body: readFileSync(f), contentType: doc ? 'application/octet-stream' : (TYPES[extname(f)] ?? 'application/octet-stream') });
});
await ctx.addInitScript(({ docs, slow }) => {
	// An older browser than this one.
	delete Promise.withResolvers;
	delete Promise.try;
	delete AbortSignal.any;
	window.saved = [];
	window.PustakamNative = {
		ready: () => (window.isReady = true),
		trying: (b) => (window.tried = b),
		isSlow: () => slow,
		foundSlow: () => (window.wasSlow = true),
		tooBig: () => '[]',
		stayAwake: (on) => (window.awake = on),
		pickFolder: () => window.pustakamFolder(docs),
		saveAs: (name) => { window.savedName = name; setTimeout(() => window.pustakamSave(true)); },
		savePiece: (b) => (window.saved.push(b), true),
		saveEnd: (whole) => ((window.savedWhole = whole), whole),
	};
}, { docs, slow });
const shot = (n) => shots && page.screenshot({ path: join(shots, `${n}.png`) });
try {
	await page.goto(HOST + '/index.html');
	await page.waitForFunction(() => window.isReady);
	ok('starts', await page.locator('#empty-add').isVisible());
	ok('nothing that needs the website', !(await page.locator('#omn-back, #omn-share, #add-link, #empty-link').evaluateAll((l) => l.some((e) => e.checkVisibility()))));
	await shot('1-empty');
	await page.click('#empty-folder');
	await page.waitForFunction((n) => window.folio.metas.length === n && !window.folio.importing, docs.length);
	ok(`a folder of ${docs.length} became a shelf`, await page.evaluate(() => window.folio.metas.every((m) => m.shelfName === 'Books')));
	ok('the screen may go off again afterwards', await page.waitForFunction(() => window.awake === false).then(() => true, () => false));
	await page.waitForTimeout(2500);
	await shot('2-shelf');
	await page.evaluate(() => window.pickedAgain = window.folio.pickFolder());
	await page.waitForTimeout(500);
	await page.waitForFunction(() => !window.folio.importing);
	ok('the same folder again adds nothing', (await page.evaluate(() => window.folio.metas.length)) === docs.length);
	await page.evaluate(() => window.folio.openBookById(window.folio.metas.find((m) => /pdf$/i.test(m.fileName)).id, 5));
	await page.waitForFunction(() => document.body.dataset.mode === 'reading');
	await page.waitForTimeout(3500);
	await shot('3-open');
	await page.goBack();
	ok('Back closes the book', await page.waitForFunction(() => !window.folio.reader.isOpen).then(() => true, () => false));
	const same = await page.evaluate(async () => {
		const bytes = crypto.getRandomValues(new Uint8Array(60000));
		const big = new File(Array(40).fill(bytes), 'x.zip');
		const gave = await window.folio.giveFile(big, 'x');
		const parts = window.saved.map((b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
		const h = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].join();
		return gave && window.savedWhole && (await h(new Blob(parts))) === (await h(big));
	});
	ok('a saved file comes out the same', same);
	await page.reload();
	await page.waitForFunction(() => window.isReady);
	ok('the books are still there next time', (await page.evaluate(() => window.folio.metas.length)) === docs.length);
} catch (e) { ok(String(e).slice(0, 300), false); await shot('fail'); }
ok(`no errors, nothing missing or outside ${[...new Set(bad)].slice(0, 6).join(' | ')}`, !bad.length);
await browser.close();
