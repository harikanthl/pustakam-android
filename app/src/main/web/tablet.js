// The tablet app's part (in place of ohmynaa.js): folders, files and saving go through Android, and Back closes a book.
import { OpenBook } from './js/openbook.js';
import { renderQueue } from './js/pdfdoc.js';
import { roomLight } from './js/roomlight.js';

const native = window.PustakamNative; // MainActivity.kt

const until = (ok) =>
	new Promise((done) => {
		const look = () => (ok() ? done() : setTimeout(look, 80));
		look();
	});
await until(() => window.folio && window.folio.lastRenderT);
const app = window.folio;

// Back closes an open book.
const reader = app.reader;
const { open, close } = reader;
const inBook = () => !!history.state?.omnBook;
let byBack = false;
reader.open = function (...args) {
	if (!this.isOpen && !inBook()) history.pushState({ omnBook: 1 }, '', location.pathname);
	return open.apply(this, args);
};
reader.close = function () {
	if (this.isOpen && this.phase !== 'closing' && inBook() && !byBack) history.back();
	return close.call(this);
};
addEventListener('popstate', () => {
	if (inBook() || !reader.isOpen) return;
	byBack = true;
	reader.close();
	byBack = false;
});

await import('./calendar.js');

/** A tablet that needs lighter drawing (MainActivity.kt decides; its files are then the ones in slow/ as well). */
const slow = native ? native.isSlow() : false;

if (native) {
	/** What the import needs of a File. Its bytes are read only when its turn comes, so a big folder fits in memory. */
	const tooBig = new Set(JSON.parse(native.tooBig()));
	const lazy = ({ id, name, type, size }) => ({
		name,
		type,
		size,
		async arrayBuffer() {
			const book = `${name}|${size}`;
			if (tooBig.has(book)) throw new Error(`${name} is too big for this tablet`);
			native.trying(book);
			const r = await fetch(`/doc/${id}`);
			if (!r.ok) throw new Error(`Could not read ${name}`);
			const bytes = await r.arrayBuffer();
			this.size = bytes.byteLength;
			return bytes;
		},
	});

	app.pickFolder = () => native.pickFolder();
	window.pustakamFolder = (docs) => {
		const paths = new Map(docs.map((d) => [lazy(d), d.path]));
		if (paths.size) app.addFolder([...paths.keys()], (f) => paths.get(f));
		else app.ui.toast('No books in that folder', 2600);
	};
	window.pustakamFiles = (docs) => app.addFiles(docs.map(lazy));

	// Saving: Android asks where, then takes the file in pieces.
	let chosen = null;
	window.pustakamSave = (ok) => chosen?.(ok);
	const base64 = (blob) =>
		new Promise((done, fail) => {
			const r = new FileReader();
			r.onload = () => done(r.result.slice(r.result.indexOf(',') + 1));
			r.onerror = () => fail(r.error);
			r.readAsDataURL(blob);
		});
	app.giveFile = async (file) => {
		const ok = await new Promise((done) => {
			chosen = done;
			native.saveAs(file.name, file.type || 'application/octet-stream');
		});
		chosen = null;
		if (!ok) return false;
		const PIECE = 3 * 256 * 1024;
		let whole = false;
		try {
			for (let at = 0; at < file.size; at += PIECE) if (!native.savePiece(await base64(file.slice(at, at + PIECE)))) throw new Error('the tablet may be out of space');
			whole = true;
		} finally {
			if (!native.saveEnd(whole) && whole) throw new Error('the file could not be finished');
		}
		return true;
	};

	// (a folder of books takes a while)
	const { queueImport } = app;
	app.queueImport = function (...args) {
		native.stayAwake(true);
		const done = queueImport.apply(this, args);
		done.finally(() => {
			native.trying('');
			if (!this.importing) native.stayAwake(false);
		});
		return done;
	};

	native.ready();
}

// In motion a coarser picture, so that it moves; sharp again the moment it rests. (Lamps flicker and pens write at full
// sharpness.) It is drawn into a corner of the canvas, which is stretched meanwhile: giving the canvas itself another size
// stops everything for a tenth of a second.
const { draw } = app;
const { canvas, renderer } = app;
const COARSE = Math.min(1, 0.8 / renderer.getPixelRatio());
canvas.style.transformOrigin = '0 100%';
let coarse = false;
let last = 0;
let run = 0;
let rest = 0;
// (upright one page is in view: every other turn only slides over to the page beside it)
let slidAt = 0;
let was = '';
const slides = () => performance.now() - slidAt < 120;
const turning = () => reader.isOpen && (reader.phase !== 'reading' || reader.sheets.length > 0 || slides());
function sharpness(low) {
	if (!slow || coarse === low) return;
	coarse = low;
	if (roomLight.quick) roomLight.quick.value = low ? 1 : 0;
	canvas.style.transform = low ? `scale(${1 / COARSE})` : '';
}
// (the page is copied off the canvas while its type is set anew: all of it, then)
const { hold } = reader;
reader.hold = function () {
	run = 0;
	sharpness(false);
	return hold.call(this);
};
// A tablet that was thought fast but isn't: told after some two seconds of movement, most of it under 30 pictures a second.
// From the next start on it is a slow one.
const gaps = [];
let told = false;
function watch(gap) {
	if (told || app.importing || gaps.push(gap) < 90) return;
	if (gaps.sort((a, b) => a - b)[45] > 34) {
		told = true;
		native?.foundSlow();
	}
	gaps.length = 0;
}
app.draw = function () {
	const now = performance.now();
	const { x, y } = this.camera.position;
	const view = `${x.toFixed(3)} ${y.toFixed(3)} ${this.camera.zoom.toFixed(4)}`;
	if (view !== was) slidAt = now;
	was = view;
	const moves = !this.lightOnly && (!reader.isOpen || turning());
	run = moves && now - last < 400 ? run + 1 : 0;
	if (!slow && run > 1) watch(now - last);
	last = now;
	if (run > 1) {
		sharpness(true);
		clearTimeout(rest);
		rest = setTimeout(() => {
			run = 0;
			sharpness(false);
			this.invalidate();
		}, 200);
	}
	const k = coarse ? COARSE : 1;
	renderer.setViewport(0, 0, this.width * k, this.height * k);
	return draw.call(this);
};

// While a leaf turns, nothing else: coming pages wait to be drawn, and the shelf behind the book stands still.
const { pump } = renderQueue;
let waits = 0;
renderQueue.pump = function () {
	if (!turning()) return pump.call(this);
	clearTimeout(waits);
	waits = setTimeout(() => this.pump(), 80);
};
window.pustakamWhenStill = (go) => (turning() ? setTimeout(window.pustakamWhenStill, 40, go) : go());
const { update } = app.shelf;
app.shelf.update = function (dt, force) {
	return !force && reader.phase === 'reading' && turning() ? false : update.call(this, dt, force);
};

// The light on a leaf in the air, and its shadow, are worked out every third frame: they change little in between.
const { fly } = OpenBook.prototype;
let flown = 0;
let count = -1;
OpenBook.prototype.fly = function (renderer, sheets) {
	if (slow && sheets.length && sheets.length === count && ++flown % 3) return;
	count = sheets.length;
	flown = 0;
	fly.call(this, renderer, sheets);
};

// Time goes on at its own pace: the website counts at most a twentieth of a second a frame, which on a slow tablet makes
// every movement slower too. (A leaf in the air keeps to that: its paper is worked out in small steps.)
const { frame } = app;
app.frame = function (tms) {
	const gap = tms / 1000 - this.lastT;
	this.timeScale = gap > 0.05 && !(reader.isOpen && reader.phase === 'reading') ? Math.min(gap, 0.15) / 0.05 : 1;
	return frame.call(this, tms);
};

// The shelf draws only what can be seen of it: no books past the screen's edges, and of a book standing spine out neither
// its pages and headbands nor the board turned away from you.
const { shelf } = app;
function seen() {
	const cam = app.cameraBase;
	const wide = (Math.tan((app.camera.fov * Math.PI) / 360) * app.width) / app.height;
	for (const e of shelf.all.values()) {
		if (!e.model) continue;
		const { group, block, back, front, spine } = e.model;
		const p = e.slot.position;
		const half = (e.d.closedW * e.slot.scale.x) / 2;
		const free = reader.isOpen || e === shelf.hiddenEntry || (shelf.lift && shelf.lift.entry === e);
		const off = p.x - cam.x;
		group.visible = free || Math.abs(off) < wide * (cam.z - p.z + half) + half + 0.5;
		const top = p.y + (e.d.Hc * e.slot.scale.x) / 2;
		const spineOut = !free && Math.abs(Math.cos(e.yaw)) < 0.03 && Math.abs(cam.y - p.y) < top - p.y;
		block.visible = !spineOut;
		if (spine.band) spine.band.mesh.visible = !spineOut;
		// (turned a quarter, its front looks to the right)
		front.visible = !spineOut || off < 1;
		back.visible = !spineOut || off > -1;
	}
}

// Making books and covers takes up to half a second each: only once the shelf has come to rest and no finger is on it, one at
// a time, the nearest first. On the way only what is about to be seen is made.
let touched = 0;
let fingers = 0;
for (const [type, n] of [['pointerdown', 1], ['pointerup', -1], ['pointercancel', -1]])
	addEventListener(
		type,
		() => {
			fingers = Math.max(0, fingers + n);
			touched = performance.now();
		},
		true,
	);
let movedAt = 0;
let madeAt = 0;
const calm = () => !fingers && performance.now() - Math.max(movedAt, touched) > 250;
const { manageBuilt, ensureCover } = shelf;
shelf.manageBuilt = function () {
	if (!calm() && this.rows.every((row, ri) => Math.abs(ri - this.rowPos) > 1.7 || row.entries.every((e, i) => e.model || Math.abs(i - row.p) > 6))) return false;
	return manageBuilt.call(this);
};
shelf.ensureCover = function (e) {
	if (e.coverState !== 'none' || !calm() || performance.now() - madeAt < (slow ? 120 : 30)) return;
	const at = this.entries.indexOf(e);
	const nearer = (o, i) => o.coverState !== 'ready' && Math.abs(i - this.p) < Math.abs(at - this.p) - 0.01;
	if (this.entries.some(nearer)) return;
	madeAt = performance.now();
	return ensureCover.call(this, e);
};
const { updateRow } = shelf;
shelf.updateRow = function (...args) {
	const moves = updateRow.apply(this, args);
	if (moves) movedAt = performance.now();
	return moves;
};
const { update: updateShelf } = shelf;
shelf.update = function (...args) {
	if (this.dragging || this.rowDragging || this.rowPos !== this.r) movedAt = performance.now();
	const moves = updateShelf.apply(this, args);
	if (moves || (reader.isOpen && reader.phase !== 'reading')) app.stage.rushing = true;
	seen();
	return moves;
};

// The books' shade on the wall costs as much as all the rest together: while they move, only every third frame.
const { stage } = app;
const { render: shade } = stage;
let shaded = 0;
stage.render = function (...args) {
	if (slow && this.rush && this.stale && ++shaded % 3) this.stale = false;
	return shade.apply(this, args);
};
