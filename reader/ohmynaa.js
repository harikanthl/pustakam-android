// Oh Mynaa's part of the reading corner: the way back, an article handed over by our reader, and offline use.
// The rest of /pustakam/ is copied in (scripts/pustakam/UPSTREAM.md); this only uses what it leaves on the page.

const KEY = 'pustakam:article';
let article = null;
try {
	article = JSON.parse(sessionStorage.getItem(KEY) || 'null');
	if (!/^#article(?::|$)/.test(location.hash)) article = null;
} catch {
	/* storage blocked: just the shelf */
}
// Only ever back to a page of ours.
const back = article && /^\/(?![/\\])/.test(article.back) ? article.back : '/writing';

const link = document.getElementById('omn-back');
link.href = back;
if (article) {
	link.lastElementChild.textContent = 'Article';
	link.title = 'Back to the article';
	link.classList.remove('s'); // over the open book too
	document.body.classList.add('from-article');
}

const until = (ok) =>
	new Promise((done) => {
		const look = () => (ok() ? done() : setTimeout(look, 80));
		look();
	});
await until(() => window.folio && window.folio.lastRenderT);
const app = window.folio;

// In our Android app (no-ops elsewhere).
const inApp = window.OhMynaaAndroid;
if (inApp) {
	// A drag down here moves a page or a list; it never means "refresh".
	const noPull = () => inApp.postMessage(JSON.stringify({ type: 'pull', ok: false }));
	noPull();
	addEventListener('pageshow', noPull);
	addEventListener('touchstart', noPull, { capture: true, passive: true });
	// Its file picker goes by the first type named, and knows no folders.
	document.getElementById('file-input').accept = '*/*';
	document.getElementById('backup-input').accept = 'application/zip';
	for (const id of ['empty-folder', 'add-folder-btn']) document.getElementById(id).style.display = 'none';
	// It takes files from a page up to 15 MB, and drops a larger one without a word.
	const give = app.giveFile;
	app.giveFile = function (file, ...rest) {
		if (file.size <= 15 * 1024 * 1024) return give.call(this, file, ...rest);
		this.ui.toast('Too large to save from the app. Open Pustakam in your browser for that.', 6000);
		return false;
	};
}

// The phone's Back closes a book opened from the shelf. (From an article, Back is the way back to it.)
const reader = app.reader;
const { open, close } = reader;
const inBook = () => !!history.state?.omnBook;
let byBack = false;
reader.open = function (entry, ...rest) {
	if (!this.isOpen && !inBook() && entry.meta.id !== window.omnArticle?.book) history.pushState({ omnBook: 1 }, '', location.pathname);
	return open.call(this, entry, ...rest);
};
reader.close = function () {
	if (this.isOpen && this.phase !== 'closing' && inBook() && !byBack) history.back();
	return close.call(this);
};
addEventListener('popstate', () => {
	if (inBook() || !reader.isOpen || reader.meta.id === window.omnArticle?.book) return;
	byBack = true;
	reader.close();
	byBack = false;
});

await import('./share.js');
await import('./link.js');
await import('./calendar.js');

// Back from the post box: the same page of the same book.
const at = /^#(book|article):([^:]+):(\d+)$/.exec(location.hash);
const pageAt = at ? +at[3] : undefined;
if (article) {
	const { bookOf } = await import('./article.js');
	// (back from the post box: the book as it was, without asking for its pictures again)
	const book = await bookOf(article, { asItIs: !!pageAt, step: (f) => app.ui.toast('Fetching the pictures…', 60_000, f) }).catch((e) => (console.error(e), null));
	if (book) {
		app.ui.hideToast();
		window.omnArticle = { book: book.id, back };
		app.openBookById(book.id, pageAt);
	} else app.ui.toast('This article couldn’t be made into a book.', 5000);
} else if (at && at[1] === 'book') app.openBookById(at[2], pageAt);

// Offline: about 10 MB of files, so only for someone who keeps books here, and not on a data saver.
if ('serviceWorker' in navigator && window.isSecureContext && !navigator.connection?.saveData && location.hostname !== 'localhost') {
	await until(() => app.metas.length);
	navigator.serviceWorker.register('sw.js').catch(() => {});
}
