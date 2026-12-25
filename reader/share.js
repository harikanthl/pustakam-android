// "Share this page": the page as it lies there, in the room's light, with what you marked. The rest of the page can dim
// so that the highlighted line is what people see. One page at a time; the picture goes to our post box or to a file.

const app = window.folio;
const $ = (id) => document.getElementById(id);
const LONG = 1500; // the picture's longer side, about

/** The page's outline on screen, from its edges (it curves toward the spine). */
function frame(r, page) {
	let [l, t, rt, b] = [Infinity, Infinity, -Infinity, -Infinity];
	for (let i = 0; i <= 8; i++)
		for (const [u, v] of [[i / 8, 0], [i / 8, 1], [0, i / 8], [1, i / 8]]) {
			const q = r.pagePx(page, u, v);
			if (!q) return null;
			[l, t, rt, b] = [Math.min(l, q[0]), Math.min(t, q[1]), Math.max(rt, q[0]), Math.max(b, q[1])];
		}
	const pad = (rt - l) * 0.035;
	l = Math.max(0, l - pad);
	t = Math.max(0, t - pad);
	return { x: l, y: t, w: Math.min(app.width, rt + pad) - l, h: Math.min(app.height, b + pad) - t };
}

/** What is highlighted on a page, as lines on screen: { pts, w }. */
function marked(r, page) {
	const a = r.pagePx(page, 0, 0.5);
	const b = r.pagePx(page, 1, 0.5);
	if (!a || !b) return [];
	const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const put = (list) => list.map(([u, v]) => r.pagePx(page, u, v)).filter(Boolean);
	const P = r.picked;
	if (P && P.page === page)
		return P.wash.map((w) => {
			const [p, q] = put([[w.x0, w.y0], [w.x0, w.y1]]);
			return { pts: put([[w.x0, (w.y0 + w.y1) / 2], [w.x1, (w.y0 + w.y1) / 2]]), w: Math.abs(q[1] - p[1]) };
		});
	return (r.ink.marks.get(page) || [])
		.filter((s) => s.tool === 'yellow' || s.tool === 'pink')
		.map((s) => {
			const pts = [];
			for (let i = 0; i < s.pts.length; i += 2) pts.push([s.pts[i], s.pts[i + 1]]);
			return { pts: put(pts), w: s.w * width * 1.15 };
		});
}

/** A photograph of the room as it is now, cut to the page. */
function photograph(r, page) {
	const box = frame(r, page);
	if (!box || box.w < 20 || box.h < 20) return null;
	const gl = app.renderer;
	const was = gl.getPixelRatio();
	// finer than the screen, where that is coarse (never past what a graphics chip takes)
	const k = Math.max(was, Math.min(3, LONG / Math.max(box.w, box.h), 4096 / Math.max(app.width, app.height)));
	const out = document.createElement('canvas');
	out.width = Math.round(box.w * k);
	out.height = Math.round(box.h * k);
	try {
		if (k !== was) gl.setPixelRatio(k);
		app.stage.stale = true;
		app.draw(); // (and read in the same breath: the canvas doesn't keep its picture)
		out.getContext('2d').drawImage(gl.domElement, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, out.width, out.height);
	} finally {
		if (k !== was) gl.setPixelRatio(was);
		app.stage.stale = true;
		app.draw();
		app.invalidate();
	}
	const lines = marked(r, page).map((m) => ({ w: m.w * k, pts: m.pts.map(([x, y]) => [(x - box.x) * k, (y - box.y) * k]) }));
	return { out, lines };
}

/** How much is on a page: the share of its middle that is darker than its paper. (Blank backs are common in books.) */
function inked({ out }) {
	const c = Object.assign(document.createElement('canvas'), { width: 90, height: 120 });
	const x = c.getContext('2d', { willReadFrequently: true });
	x.drawImage(out, out.width * 0.15, out.height * 0.1, out.width * 0.7, out.height * 0.8, 0, 0, 90, 120);
	const d = x.getImageData(0, 0, 90, 120).data;
	const l = [];
	for (let i = 0; i < d.length; i += 4) l.push(d[i] + d[i + 1] + d[i + 2]);
	const paper = [...l].sort((a, b) => a - b)[Math.floor(l.length * 0.8)];
	return l.filter((v) => Math.abs(v - paper) > paper * 0.12).length / l.length;
}

/** The same picture with all but the lines in shade. */
function lit({ out, lines }) {
	const copy = () => Object.assign(document.createElement('canvas'), { width: out.width, height: out.height });
	const light = copy();
	const g = light.getContext('2d');
	g.lineCap = g.lineJoin = 'round';
	g.strokeStyle = g.shadowColor = '#000';
	for (const { pts, w } of lines) {
		if (!pts.length) continue;
		g.lineWidth = w * 1.25;
		g.shadowBlur = w * 0.7; // a soft edge, as light has
		g.beginPath();
		pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
		if (pts.length === 1) g.lineTo(pts[0][0] + 0.1, pts[0][1]);
		g.stroke();
	}
	g.shadowBlur = 0;
	g.globalCompositeOperation = 'source-in';
	g.drawImage(out, 0, 0);
	const done = copy();
	const c = done.getContext('2d');
	c.drawImage(out, 0, 0);
	c.fillStyle = 'rgb(10 8 5 / 0.56)';
	c.fillRect(0, 0, done.width, done.height);
	c.drawImage(light, 0, 0);
	return done;
}

const box = document.createElement('dialog');
box.id = 'omn-share-box';
box.className = 'omn-box';
box.setAttribute('aria-labelledby', 'omn-share-name');
box.innerHTML = `
	<header><h2 id="omn-share-name">Share this page</h2><button type="button" class="ib" data-do="close" aria-label="Close"></button></header>
	<div class="shot"><img alt=""></div>
	<div class="seg" role="radiogroup" aria-label="Page"></div>
	<label class="line"><span>Light up my highlight</span><button type="button" class="switch" role="switch" aria-label="Light up my highlight"></button></label>
	<footer><button type="button" class="btn" data-do="save">Save picture</button><button type="button" class="btn main" data-do="post">Post</button></footer>`;
document.body.append(box);
box.querySelector('[data-do="close"]').innerHTML = $('panel-close').innerHTML;
const [img, seg, line, sw] = ['img', '.seg', '.line', '.switch'].map((q) => box.querySelector(q));
let now = null; // { page, meta, name, shot, glow }

const picture = () => (now.glow && now.shot.lines.length ? lit(now.shot) : now.shot.out);
function show() {
	line.hidden = !now.shot.lines.length;
	sw.setAttribute('aria-checked', String(now.glow));
	for (const b of seg.children) b.setAttribute('aria-checked', String(+b.dataset.page === now.page));
	now.pic = picture();
	img.src = now.pic.toDataURL('image/jpeg', 0.8);
	img.alt = `Page ${now.name} of ${now.meta.title}`;
}
function take(page) {
	const r = app.reader;
	const shot = photograph(r, page);
	if (!shot) return false;
	now = { page, meta: r.meta, name: r.pageName(page), shot, glow: now?.glow ?? true };
	show();
	return true;
}

function open() {
	const r = app.reader;
	if (!r.isOpen) return;
	now = null;
	// the pages lying open; the one with the picked words, or with a highlight, first
	const { left, right } = r.spreadPages();
	const pages = [left, right].filter(Boolean);
	const seen = pages.filter((p) => frame(r, p));
	const first = (r.picked && r.picked.page) || seen.find((p) => marked(r, p).length) || (r.solo && seen[r.side ? seen.length - 1 : 0]) || seen[0];
	if (!first || !take(first)) return app.ui.toast('Let the page settle, then try again');
	// nothing marked, and this one is blank: the page across from it
	if (!now.shot.lines.length && seen.length > 1 && inked(now.shot) < 0.02) take(seen.find((p) => p !== first));
	seg.innerHTML = seen.map((p) => `<button type="button" role="radio" data-page="${p}"></button>`).join('');
	for (const b of seg.children) b.textContent = `Page ${r.pageName(+b.dataset.page)}`;
	seg.hidden = seen.length < 2;
	show();
	app.ui.closePopovers();
	box.showModal();
}

seg.addEventListener('click', (e) => {
	const b = e.target.closest('[data-page]');
	if (b) take(+b.dataset.page);
});
sw.addEventListener('click', () => {
	now.glow = !now.glow;
	show();
});
box.addEventListener('keydown', (e) => e.stopPropagation()); // (the arrows would turn the page behind)
box.addEventListener('click', (e) => {
	const what = e.target === box ? 'close' : e.target.closest('[data-do]')?.dataset.do;
	if (what === 'close') box.close();
	if (what === 'save')
		now.pic.toBlob(
			(b) => {
				const a = document.createElement('a');
				a.href = URL.createObjectURL(b);
				a.download = `${now.meta.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)}, page ${now.name}.jpg`;
				a.click();
				setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
			},
			'image/jpeg',
			0.92
		);
	if (what === 'post') {
		const { meta, name, page } = now;
		const link = meta.id === window.omnArticle?.book ? location.origin + window.omnArticle.back.replace(/\/read(?:\?.*)?$/, '') : '';
		try {
			sessionStorage.setItem('pustakam:share', JSON.stringify({ image: now.pic.toDataURL('image/jpeg', 0.88), title: meta.title, author: meta.author || '', page: String(name), link }));
		} catch {
			return app.ui.toast('This browser has no room for the picture. Save it instead.', 4000);
		}
		// Cancel in the post box comes back to this page of the book.
		history.replaceState(history.state, '', `#${link ? 'article' : 'book'}:${meta.id}:${page}`);
		location.assign('/note?from=book');
	}
});

$('omn-share').addEventListener('click', open);
// (before the app's own listener there, which copies for any button it doesn't know)
$('picked').addEventListener(
	'click',
	(e) => {
		if (!e.target.closest('#omn-share-line')) return;
		e.stopImmediatePropagation();
		open();
	},
	true
);
