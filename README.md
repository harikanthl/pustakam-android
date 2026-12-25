# Pustakam for Android

Pustakam ("book" in Telugu) puts your PDFs, EPUBs and text files on a 3D shelf, as books you can open, mark and write in. This is the Android tablet app: a small Kotlin shell around the Pustakam web reader, with changes that make it usable on old, slow tablets. It was made for a 2017 Amazon Fire HD 10 (Fire OS 5, Android 5.1).

- Works fully offline. The app has no internet permission.
- Imports single files or a whole folder.
- Keeps books on the device, and saves copies where you choose.

## The reader is not included

**This repository does not build on its own.** The web reader is based on [Folio](https://github.com/proclus381/folio) by proclus381, which has no licence at the time of writing, so its code is not republished here. `page.glsl` and the replacements in `app/build.gradle.kts` are written against that reader and quote short pieces of it.

The build expects the Pustakam version of the reader, not plain Folio, and stops if a piece it changes isn't there.

## What's here

| File | What it does |
|---|---|
| `app/src/main/java/.../MainActivity.kt` | The WebView, file and folder pickers, saving, and crash protection for imports |
| `app/src/main/web/tablet.js` | The tablet's side of the reader: importing, the Back button, and drawing less while things move |
| `app/src/main/web/page.glsl` | A lighter shader for the open page |
| `app/build.gradle.kts` | Copies the reader into the app and applies the tablet changes |
| `test/web.mjs` | Checks the built pages in Chrome |

## Building

You need the Android SDK, Gradle 9.6 and a copy of the Pustakam reader:

```sh
gradle :app:assembleDebug -Preader=/path/to/pustakam-reader
```

Without `-Preader`, it looks in `../static/pustakam`.

To run the checks, unzip the APK and use Node with `playwright-core` and Chrome installed:

```sh
node test/web.mjs <unzipped apk>/assets/web <folder with a few books> [folder for screenshots]
```

## Speed on the 2017 Fire HD 10

| | Before | After |
|---|---|---|
| Moving one book along the shelf | 4–5 s | about 0.9 s |
| Shelf smoothness | about 8 fps | usually 42–46 fps |
| Page turns | 1–5 fps | about 17 fps |

## Known limits

- Opening a book takes about 2 seconds, and about 4 the first time.
- A book that needs more memory than the tablet has can close the app. After that happens twice, the app skips that book.

## Licence

[MIT](LICENSE), for the code written for this app. It does not cover the short pieces of [Folio](https://github.com/proclus381/folio) quoted in `app/src/main/web/page.glsl`, `app/src/main/web/tablet.js` and `app/build.gradle.kts`: those belong to Folio's author, who has not published a licence for them.
