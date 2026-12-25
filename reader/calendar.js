// The reading calendar: each day is a little shelf, with the books read that day standing on it in their own cloth.
// Dashed: planned. The year's finished books stand together at the top. Kept on this device, and in backups (folio.*).
import { status } from './js/arrange.js';
import { $, esc } from './js/ui-common.js';

const app = window.folio;
const KEY = 'folio.diary'; // { id: { t title, c cloth, art article?, days: [day…], done: day | 0 (taken back), plan: day } }
const DAY = /^\d{4}-\d\d-\d\d$/;
const day1 = (x) => (typeof x === 'string' && DAY.test(x) ? x : undefined);
/** What is kept, each part only if it is what it should be (a backup may come from anywhere). */
function read(json) {
	let d;
	try {
		d = JSON.parse(json);
	} catch {
		/* not ours, or cut short */
	}
	const out = {};
	for (const [id, b] of Object.entries(d && typeof d === 'object' ? d : {})) {
		if (!b || !Array.isArray(b.days)) continue;
		out[id] = { t: String(b.t ?? ''), c: String(b.c ?? ''), art: b.art ? 1 : 0, days: b.days.filter(day1), done: b.done === 0 ? 0 : day1(b.done), plan: day1(b.plan) };
	}
	return out;
}
const kept = () => {
	try {
		return localStorage.getItem(KEY);
	} catch {
		return ''; // storage blocked
	}
};
/** The books as they are called and bound now; those no longer on the shelf, as they were. */
function load() {
	const d = read(kept());
	for (const m of app.metas) if (d[m.id]) Object.assign(d[m.id], { t: m.title, c: m.look?.cloth || d[m.id].c });
	return d;
}
/** Changes what is kept; read afresh each time (another tab may have written). */
function change(fn) {
	const d = load();
	fn(d);
	try {
		localStorage.setItem(KEY, JSON.stringify(d));
	} catch {
		app.ui.toast('This device has no room to keep your calendar', 4000);
	}
	return d;
}

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => ((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)(new Date(t));
const today = () => dayOf(Date.now());
const dateOf = (day) => new Date(`${day}T12:00:00`);
const say = (day, o) => dateOf(day).toLocaleDateString('en-IN', o);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const cloth = (b) => (/^#[0-9a-f]{6}$/i.test(b.c) ? b.c : '#8b98a5');
const metaOf = (id) => app.metas.find((m) => m.id === id);
const entry = (d, m) => Object.assign((d[m.id] ||= { days: [] }), { t: m.title, c: m.look?.cloth, art: m.article ? 1 : 0 });

// ---- what is noted by itself: a day counts once a page was turned; a book is finished at its last pages
const reader = app.reader;
const { open, saveSpread } = reader;
let from = null;
reader.open = function (e, ...rest) {
	if (!this.isOpen) from = { id: e.meta.id, spread: e.meta.spread || 0 };
	return open.call(this, e, ...rest);
};
reader.saveSpread = function (...a) {
	const r = saveSpread.apply(this, a);
	const m = this.meta;
	if (m && from?.id === m.id && (m.spread || 0) !== from.spread) {
		from.spread = m.spread || 0; // (left open overnight and shut in the morning: nothing was read since)
		const day = today();
		const was = load()[m.id];
		const ended = status(m) === 'finished' && was?.done === undefined;
		if (ended || !was?.days.includes(day) || (was.plan && was.plan <= day))
			change((d) => {
				const b = entry(d, m);
				if (!b.days.includes(day)) b.days.push(day);
				if (ended) b.done = day;
				if (b.plan && b.plan <= day) delete b.plan;
			});
	}
	return r;
};
// Books read before there was a calendar: on the day they were last open.
if (kept() === null)
	change((d) => {
		for (const m of app.metas) {
			const s = status(m);
			if (!m.openedAt || s === 'unread') continue;
			const b = entry(d, m);
			b.days.push(dayOf(m.openedAt));
			if (s === 'finished') b.done = dayOf(m.openedAt);
		}
	});

// A backup brought back to a shelf that has books already (js/backup.js calls this): its reading days join ours.
window.omnDiary = (json) =>
	change((d) => {
		for (const [id, b] of Object.entries(read(json))) {
			const x = (d[id] ||= b);
			if (x === b) continue;
			x.days = [...new Set([...x.days, ...b.days])];
			x.done ??= b.done;
			x.plan ??= b.plan;
		}
	});

// ---- the panel
let month = ''; // 'YYYY-MM'
let picked = '';

/** Days in a row up to today (or yesterday: today isn't over). */
function streak(days) {
	const t = dateOf(today());
	if (!days.has(dayOf(t))) t.setDate(t.getDate() - 1);
	let n = 0;
	for (; days.has(dayOf(t)); t.setDate(t.getDate() - 1)) n++;
	return n;
}

const spine = (b, cls = '') => `<i class="sp ${cls}" style="--c:${cloth(b)}"></i>`;

function draw(focus) {
	const d = load();
	const all = Object.entries(d);
	const now = today();
	const year = month.slice(0, 4);
	const done = all.filter(([, b]) => b.done && b.done.startsWith(year)).sort((a, b) => (a[1].done < b[1].done ? -1 : 1));
	const arts = done.filter(([, b]) => b.art).length;
	const daysRead = new Set(all.flatMap(([, b]) => b.days));
	const inYear = [...daysRead].filter((x) => x.startsWith(year)).length;
	const row = streak(daysRead);
	const plans = all.filter(([id, b]) => b.plan && metaOf(id)).sort((a, b) => (a[1].plan < b[1].plan ? -1 : 1));

	const first = dateOf(`${month}-01`);
	const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
	const cells = Array.from({ length: n }, (_, i) => {
		const day = `${month}-${pad(i + 1)}`;
		const read = all.filter(([, b]) => b.days.includes(day) || b.done === day);
		const plan = plans.filter(([, b]) => b.plan === day);
		const said = [read.length && `${count(read.length, 'book')} read`, plan.length && `${plan.length} planned`].filter(Boolean).join(', ');
		const spines = [...read.map(([, b]) => spine(b, b.done === day ? 'done' : '')), ...plan.map(([, b]) => spine(b, 'plan'))];
		return `<button type="button" role="gridcell" data-day="${day}" aria-label="${say(day, { day: 'numeric', month: 'long' })}${said ? `: ${said}` : ''}" aria-selected="${day === picked}" tabindex="${day === picked ? 0 : -1}"${day === now ? ' class="now" aria-current="date"' : ''}><b>${i + 1}</b><span>${spines.slice(0, 4).join('')}</span></button>`;
	});

	const its = all.filter(([, b]) => b.days.includes(picked) || b.done === picked || (b.plan === picked));
	const li = ([id, b], when = '') => {
		const m = metaOf(id);
		const planned = b.plan && (when || b.plan === picked) && !b.days.includes(picked);
		return `<li>${spine(b, planned ? 'plan' : '')}<div><b>${esc(b.t || 'A book')}</b><span>${when || (b.done === picked ? 'Finished' : planned ? 'Planned' : 'Read')}</span></div>
			${m && (planned || when) ? `<button type="button" class="btn" data-read="${esc(id)}">Read</button>` : ''}
			${!planned && !when && (!b.done || b.done === picked) ? `<button type="button" class="btn" data-done="${esc(id)}" aria-pressed="${b.done === picked}">${b.done === picked ? 'Not finished' : 'Finished it'}</button>` : ''}
			<button type="button" class="ib" data-off="${esc(id)}" data-what="${planned || when ? 'plan' : 'day'}" aria-label="Take ${esc(b.t || 'it')} off the calendar">${$('panel-close').innerHTML}</button></li>`;
	};
	const soon = plans.filter(([, b]) => b.plan !== picked);
	const free = [...app.metas].filter((m) => d[m.id]?.plan !== picked).sort((a, b) => a.title.localeCompare(b.title));
	const html = `<div id="omn-cal">
		<div class="sum"><b>${done.length - arts}</b> ${done.length - arts === 1 ? 'book' : 'books'} and <b>${arts}</b> ${arts === 1 ? 'article' : 'articles'} finished in ${year}</div>
		<div class="year" ${done.length ? `role="img" aria-label="Finished in ${year}: ${esc(done.map(([, b]) => b.t).join(', '))}"` : ''}>${done.length ? done.map(([, b], i) => `<i class="sp" style="--c:${cloth(b)};--h:${[44, 38, 41, 35, 40][i % 5]}px" title="${esc(b.t)}"></i>`).join('') : '<p>The books you finish will stand here.</p>'}</div>
		${inYear ? `<p>${count(inYear, 'day')} with a book${row > 1 && year === now.slice(0, 4) ? ` · ${row} days in a row` : ''}</p>` : ''}
		<div class="head"><button type="button" class="ib" data-go="-1" aria-label="Month before">‹</button><h3 aria-live="polite">${say(`${month}-01`, { month: 'long', year: 'numeric' })}</h3><button type="button" class="ib" data-go="1" aria-label="Month after">›</button></div>
		<div class="days" aria-hidden="true">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span>${x}</span>`).join('')}</div>
		<div class="grid" role="grid" aria-label="Days" style="--at:${first.getDay() + 1}">${cells.join('')}</div>
		<section><h3>${picked === now ? 'Today' : say(picked, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
			${its.length ? `<ul>${its.map((x) => li(x)).join('')}</ul>` : `<p>${picked < now ? 'No reading that day.' : picked === now ? 'Nothing yet today.' : 'Nothing planned.'}</p>`}
			${picked >= now && free.length ? `<form><select aria-label="Book to plan"><option value="">Plan a book for ${picked === now ? 'today' : 'this day'}…</option>${free.map((m) => `<option value="${esc(m.id)}">${esc(m.title.slice(0, 80))}</option>`).join('')}</select></form>` : ''}
		</section>
		${soon.length ? `<section><h3>Coming up</h3><ul>${soon.slice(0, 12).map((x) => li(x, x[1].plan < now ? `Was for ${say(x[1].plan, { day: 'numeric', month: 'short' })}` : x[1].plan === now ? 'Today' : say(x[1].plan, { weekday: 'short', day: 'numeric', month: 'short' }))).join('')}</ul></section>` : ''}
	</div>`;
	const body = $('panel-body');
	if (app.ui.panelMode === 'calendar') {
		const top = body.scrollTop;
		body.innerHTML = html;
		body.scrollTop = top;
	} else app.ui.openPanel('calendar', 'Reading calendar', html);
	if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
}

function show(day) {
	picked = day;
	month = day.slice(0, 7);
}
function go(by) {
	const t = dateOf(`${month}-01`);
	t.setMonth(t.getMonth() + by);
	const m = dayOf(t).slice(0, 7);
	show(m === today().slice(0, 7) ? today() : `${m}-01`);
}

$('panel-body').addEventListener('click', (e) => {
	if (app.ui.panelMode !== 'calendar') return;
	const b = e.target.closest('button');
	if (!b) return;
	const { day, read, done, off, what } = b.dataset;
	if (day) {
		show(day);
		draw(`[data-day="${day}"]`);
	} else if (b.dataset.go) {
		go(+b.dataset.go);
		draw(`[data-go="${b.dataset.go}"]`);
	} else if (read) {
		app.ui.closePanel();
		app.openBookById(read);
	} else if (done) {
		change((d) => d[done] && (d[done].done = d[done].done === picked ? 0 : picked));
		draw(`[data-done="${CSS.escape(done)}"]`);
	} else if (off) {
		change((d) => {
			const x = d[off];
			if (!x) return;
			if (what === 'plan') delete x.plan;
			else {
				x.days = x.days.filter((y) => y !== picked);
				if (x.done === picked) x.done = 0;
			}
			if (!x.days.length && !x.done && !x.plan && !metaOf(off)) delete d[off];
		});
		draw(`[data-day="${picked}"]`);
	}
});
$('panel-body').addEventListener('change', (e) => {
	if (app.ui.panelMode !== 'calendar' || !e.target.matches('#omn-cal select')) return;
	const m = metaOf(e.target.value);
	if (m) change((d) => (entry(d, m).plan = picked));
	draw(`[data-day="${picked}"]`);
});
// The arrow keys walk through the days.
$('panel-body').addEventListener('keydown', (e) => {
	const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
	if (!by || app.ui.panelMode !== 'calendar' || !e.target.dataset.day) return;
	e.preventDefault();
	e.stopPropagation();
	const t = dateOf(picked);
	t.setDate(t.getDate() + by);
	show(dayOf(t));
	draw(`[data-day="${picked}"]`);
});

const btn = $('omn-cal-btn');
const { openPanel, closePanel } = app.ui;
const sync = () => btn.setAttribute('aria-pressed', String(app.ui.panelMode === 'calendar'));
app.ui.openPanel = function (...a) {
	const r = openPanel.apply(this, a);
	sync();
	return r;
};
app.ui.closePanel = function (...a) {
	const r = closePanel.apply(this, a);
	sync();
	return r;
};
btn.addEventListener('click', () => {
	if (app.ui.panelMode === 'calendar') return app.ui.closePanel();
	show(today());
	draw();
});

// A book planned for today: said once a day, on the shelf.
const due = Object.entries(load()).find(([id, b]) => b?.plan === today() && metaOf(id));
if (due && !reader.isOpen) {
	try {
		if (localStorage.getItem('pustakam:told') !== today()) app.ui.toast(`Planned for today: ${due[1].t}`, 5000);
		localStorage.setItem('pustakam:told', today());
	} catch {
		/* storage blocked */
	}
}
