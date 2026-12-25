// An article (clean HTML from our reader) as a book: a small EPUB made here, its pictures inside.
// The browser fetches the pictures itself. A site that doesn't let other pages read its pictures keeps them: the book says so.
import { zip } from './js/zip.js';
import { printOf } from './js/textbook.js';

const app = window.folio;
const FROM = 'pustakam:from'; // which book an article became: { its address: { print, id, full } }
const MOST = 60; // pictures in one book
const LONG = 1400; // a picture's longer side, at most

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const made = () => {
	try {
		return JSON.parse(localStorage.getItem(FROM)) || {};
	} catch {
		return {};
	}
};

/** A drawing (SVG): the browser only opens those as an <img>, where nothing in them runs. */
async function drawing(blob) {
	const im = new Image();
	im.src = URL.createObjectURL(blob);
	try {
		await im.decode();
		return im;
	} finally {
		URL.revokeObjectURL(im.src);
	}
}

/** As a JPEG no larger than a page needs; null for what isn't a picture worth a page (a spacer, an icon). */
async function jpeg(blob) {
	if (blob.size > 20 << 20) return null; // (a small phone would choke on it)
	const im = await (blob.type.startsWith('image/svg') ? drawing(blob) : createImageBitmap(blob));
	if (im.width <= 48 || im.height <= 48) return null;
	const k = Math.min(1, LONG / Math.max(im.width, im.height));
	const c = Object.assign(document.createElement('canvas'), { width: Math.round(im.width * k), height: Math.round(im.height * k) });
	const x = c.getContext('2d');
	x.fillStyle = '#fff';
	x.fillRect(0, 0, c.width, c.height);
	x.drawImage(im, 0, 0, c.width, c.height);
	im.close?.();
	return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.85));
}

/** Where to fetch a picture: ours from our own address, others from theirs. */
function placeOf(src) {
	if (!src) return null;
	let u;
	try {
		u = new URL(src, location.href);
	} catch {
		return null;
	}
	if (/^media\.(?:ohmynaa\.com|indianfriends\.site)$/.test(u.hostname)) return `${location.origin}/media${u.pathname}`;
	if (u.origin === location.origin) return u.href;
	if (u.protocol === 'http:') u.protocol = 'https:'; // (a secure page may not ask for the other kind)
	return u.protocol === 'https:' ? u.href : null;
}

/** Fetches the pictures and points each <img> at its file in the book. `kept`: how many their site didn't let us read. */
async function pictures(root, step, signal) {
	const wanted = new Map(); // address → its <img>s
	for (const img of root.querySelectorAll('img')) {
		const src = placeOf(img.dataset.src || img.getAttribute('src'));
		if (src && (wanted.has(src) || wanted.size < MOST)) wanted.set(src, [...(wanted.get(src) || []), img]);
	}
	const files = [];
	const good = new Set();
	const todo = [...wanted].map(([src, imgs], i) => ({ src, imgs, name: `img/${i + 1}.jpg` }));
	let kept = 0;
	let done = 0;
	const work = async () => {
		for (let at; !signal?.aborted && (at = todo.shift()); ) {
			try {
				const r = await fetch(at.src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) });
				const pic = r.ok && (await jpeg(await r.blob()).catch(() => null));
				if (pic) {
					files.push({ name: at.name, blob: pic });
					for (const img of at.imgs) {
						const alt = img.getAttribute('alt') || '';
						for (const a of [...img.attributes]) img.removeAttribute(a.name);
						img.setAttribute('src', at.name);
						img.setAttribute('alt', alt);
						good.add(img);
					}
				}
			} catch {
				kept++;
			}
			step(++done / wanted.size);
		}
	};
	await Promise.all([work(), work(), work(), work()]);
	for (const img of root.querySelectorAll('img')) {
		if (good.has(img)) continue;
		const fig = img.closest('figure');
		img.remove();
		if (fig && !fig.querySelector('img, table, pre, blockquote')) fig.remove();
	}
	files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
	return { files, kept, full: !kept || navigator.onLine };
}

async function epub(a, step, signal) {
	// (a document of its own: nothing in it loads or runs)
	const root = new DOMParser().parseFromString(a.html, 'text/html').body;
	for (const el of root.querySelectorAll('script, style, iframe, object, embed, svg, video, audio, button, form, input')) el.remove();
	const { files, kept, full } = await pictures(root, step, signal);
	for (const el of root.querySelectorAll('a')) el.replaceWith(...el.childNodes);
	const heads = [...root.querySelectorAll('h2')].filter((h) => h.textContent.trim());
	heads.forEach((h, i) => (h.id = `h${i + 1}`));
	if (a.url) root.append(document.createElement('hr'), Object.assign(document.createElement('p'), { textContent: `First published at ${a.url}${kept ? `. ${kept === 1 ? 'One picture is' : `${kept} pictures are`} only there: that site doesn’t let them be copied. To have them, save the article as a PDF and add that.` : ''}` }));
	const text = new XMLSerializer().serializeToString(root).replace(/^<body[^>]*>|<\/body>$/g, '');
	const page = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${esc(a.title)}</title></head><body>${body}</body></html>`;
	const day = /^\d{4}-\d\d-\d\d/.exec(a.published || '')?.[0];
	const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${esc(a.from)}</dc:identifier><dc:title>${esc(a.title)}</dc:title>${a.author ? `<dc:creator>${esc(a.author)}</dc:creator>` : ''}${a.site ? `<dc:publisher>${esc(a.site)}</dc:publisher>` : ''}${day ? `<dc:date>${day}</dc:date>` : ''}<dc:language>en</dc:language>
</metadata><manifest><item id="t" href="text.xhtml" media-type="application/xhtml+xml"/><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${files.map((f, i) => `<item id="i${i}" href="${f.name}" media-type="image/jpeg"/>`).join('')}</manifest><spine><itemref idref="t"/></spine></package>`;
	const nav = page(`<nav epub:type="toc"><ol>${(heads.length ? heads : [root]).map((h) => `<li><a href="text.xhtml${h.id ? `#${h.id}` : ''}">${esc(h === root ? a.title : h.textContent.trim())}</a></li>`).join('')}</ol></nav>`);
	const date = new Date(2000, 0, 1); // (the same article makes the same file)
	const put = (name, s) => ({ name, blob: s instanceof Blob ? s : new Blob([s]), date });
	const all = [
		put('mimetype', 'application/epub+zip'),
		put('META-INF/container.xml', '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
		put('content.opf', opf),
		put('nav.xhtml', nav),
		put('text.xhtml', page(text)),
		...files.map((f) => put(f.name, f.blob))
	];
	const name = a.title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 60) || 'Article';
	return { file: new File([await zip(all)], `${name}.epub`, { type: 'application/epub+zip' }), full, kept };
}

/**
 * The article's book, made now or found on the shelf. `a.from`: its address, by which it is known again.
 * step(0…1) while pictures come; `signal` stops it before anything is added. Null when it couldn't be kept.
 */
export async function bookOf(a, { step = () => {}, asItIs = false, signal = null, missing = () => {} } = {}) {
	const print = await printOf(new TextEncoder().encode(`${a.title}\n${a.html}`).buffer);
	const was = made()[a.from];
	const had = was && was.print === print && app.metas.find((m) => m.id === was.id);
	if (had && (was.full || asItIs)) return had;
	const { file, full, kept } = await epub(a, step, signal);
	if (signal?.aborted) return null;
	const mark = await printOf(await file.arrayBuffer());
	const have = () => app.metas.find((m) => m.fingerprint === mark);
	if (!have()) await app.addFiles([file]);
	const book = have();
	if (!book) return null;
	// (from an EPUB a title is cut at its colon; an article keeps all of it)
	const title = a.title.replace(/\s+/g, ' ').trim().slice(0, 200);
	if (!book.article) {
		const other = !!title && book.title !== title;
		if (other) book.title = title;
		book.article = true; // (counted by itself in the calendar)
		await app.updateMeta(book, { retexture: other });
	}
	try {
		const all = Object.entries({ ...made(), [a.from]: { print, id: book.id, full } });
		localStorage.setItem(FROM, JSON.stringify(Object.fromEntries(all.slice(-300))));
	} catch {
		/* storage blocked: it is known by its contents */
	}
	if (kept && full) missing(kept);
	return book;
}
