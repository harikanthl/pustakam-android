// The member's own look (Settings → Display), before the first paint: as src/app.html does.
(function () {
	var d = document.documentElement;
	var t, ac;
	try {
		t = localStorage.getItem('theme');
		ac = localStorage.getItem('accent');
	} catch (e) { /* storage blocked */ }
	if (t !== 'light' && t !== 'dim' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	d.dataset.theme = t;
	document.querySelector('meta[name="theme-color"]').content = t === 'dim' ? '#15202b' : t === 'dark' ? '#000000' : '#ffffff';
	if (ac && /^(blue|green|pink|violet|orange|yellow|red|teal|indigo)$/.test(ac)) d.dataset.accent = ac;
})();
