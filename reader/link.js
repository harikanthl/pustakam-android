// "A link to an article": our reader finds the article's text (/api/book-link), and it is set here as a book like any other.
import { bookOf } from './article.js';

const app = window.folio;
const $ = (id) => document.getElementById(id);
const KEPT = 'pustakam:link'; // (the link typed, over a trip to the login page)

const box = document.createElement('dialog');
box.id = 'omn-link-box';
box.className = 'omn-box';
box.setAttribute('aria-labelledby', 'omn-link-name');
box.innerHTML = `
	<form novalidate>
		<header><h2 id="omn-link-name">Add from a link</h2><button type="button" class="ib" data-do="close" aria-label="Close"></button></header>
		<div class="body"><p>Paste a link to a blog post or article, and it becomes a book.</p>
		<input type="url" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://" aria-label="Link to the article" aria-describedby="omn-link-why">
		<p id="omn-link-why" role="alert"></p></div>
		<footer><a class="btn main" hidden>Log in</a><button type="submit" class="btn main">Make the book</button></footer>
	</form>`;
document.body.append(box);
box.querySelector('[data-do="close"]').innerHTML = $('panel-close').innerHTML;
const [form, field, why, login, go] = ['form', 'input', '#omn-link-why', 'a', '[type="submit"]'].map((q) => box.querySelector(q));
login.href = `/login?next=${encodeURIComponent('/pustakam/#link')}`;

let asked = null; // the request under way
function say(text, needsLogin = false) {
	why.textContent = text;
	login.hidden = !needsLogin;
	go.hidden = needsLogin;
}
function busy(on) {
	go.disabled = field.readOnly = on;
	go.textContent = on ? 'Fetching…' : 'Make the book';
}

export function open(link = '') {
	app.ui.closePopovers();
	field.value = link;
	say('');
	busy(false);
	if (!box.open) box.showModal();
	field.focus();
}

async function make() {
	const url = field.value.trim();
	if (!url) return say('Paste a link first.');
	const ask = (asked = new AbortController());
	say('');
	busy(true);
	try {
		const r = await fetch('/api/book-link', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ url }), signal: ask.signal });
		const a = await r.json().catch(() => null);
		if (r.status === 401) {
			try {
				sessionStorage.setItem(KEPT, url);
			} catch {
				/* storage blocked: typed again */
			}
			return say('Log in to add articles from a link.', true);
		}
		if (!r.ok || !a?.html) return say(a?.message || 'That didn’t work. Try again in a minute.');
		let hint = false;
		const book = await bookOf({ ...a, from: a.url }, { signal: ask.signal, missing: () => (hint = true), step: () => ask.signal.aborted || (go.textContent = 'Fetching the pictures…') });
		if (ask.signal.aborted) return;
		if (!book) return say('The book couldn’t be kept: this device may be out of space.');
		box.close();
		app.openBookById(book.id);
		if (hint) app.ui.toast('This site keeps its pictures to itself. To have them, save the article as a PDF and add that.', 9000);
	} catch {
		if (!ask.signal.aborted) say(navigator.onLine ? 'That didn’t work. Try again in a minute.' : 'You’re offline. Try again when you’re connected.');
	} finally {
		if (asked === ask) busy(false);
	}
}

form.addEventListener('submit', (e) => {
	e.preventDefault();
	if (!go.disabled) make();
});
box.addEventListener('keydown', (e) => e.stopPropagation()); // (letters and arrows move the shelf behind)
box.addEventListener('close', () => asked?.abort());
box.addEventListener('click', (e) => {
	if (e.target === box || e.target.closest('[data-do="close"]')) box.close();
});
$('add-link').addEventListener('click', () => open());
$('empty-link').addEventListener('click', () => open());

// Back from logging in, with the link that was typed.
if (location.hash === '#link') {
	let link = '';
	try {
		link = sessionStorage.getItem(KEPT) || '';
		sessionStorage.removeItem(KEPT);
	} catch {
		/* storage blocked */
	}
	history.replaceState(history.state, '', location.pathname);
	open(link);
}
