Promise.withResolvers ??= function () { let resolve, reject; const promise = new this((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
Promise.try ??= function (fn, ...args) { return new this((done) => done(fn(...args))); };
AbortSignal.any ??= (all) => { const c = new AbortController(); for (const s of all) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal }); } return c.signal; };
