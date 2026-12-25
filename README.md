# Pustakam for Android

Pustakam ("book" in Telugu) puts your PDFs, EPUBs and text files on a 3D shelf, as books you can open, mark and write in. This is the Android tablet app: a small Kotlin shell around the Pustakam web reader, for tablets from Android 5.1 to Android 16. It was first made for a 2017 Amazon Fire HD 10 (Fire OS 5), and draws more on tablets that can.

- Works fully offline. The app has no internet permission.
- Imports single files or a whole folder.
- Keeps books on the device, and saves copies where you choose.

## Fast and slow tablets

A tablet with 6 GB of memory or more gets the full picture: every light and shadow, and sharp while it moves. Older or smaller ones get lighter drawing. If a tablet with enough memory still turns out to be slow, the app notices while the shelf moves, and uses the lighter drawing from its next start.

## What's here

| File | What it does |
|---|---|
| `app/src/main/java/.../MainActivity.kt` | The WebView, file and folder pickers, saving, and crash protection for imports |
| `app/src/main/web/tablet.js` | The tablet's side of the reader: importing, the Back button, and drawing less while things move on a slow tablet |
| `app/src/main/web/page.glsl` | A lighter shader for the open page, for slow tablets |
| `reader/` | The Pustakam reader: shelf, books, page turns, marks and typesetter. Articles by link and sharing need the Oh Mynaa website and are left out of the Android app |
| `app/build.gradle.kts` | Copies the reader into the app and applies the tablet changes: `web/` for all, `slow/` for slow tablets |
| `test/web.mjs` | Checks the built pages in Chrome |

## Building

You need JDK 17 or newer and the Android SDK (set `ANDROID_HOME`, or `sdk.dir` in `local.properties`).

```sh
./gradlew :app:assembleDebug
```

The app is then at `app/build/outputs/apk/debug/app-debug.apk`. To build with another copy of the reader, add `-Preader=/path/to/it`.

To run the checks, unzip the APK and use Node with `playwright-core` and Chrome installed:

```sh
node test/web.mjs <unzipped apk>/assets/web <folder with a few books> [folder for screenshots]
```

Set `SLOW=1` to check the pages a slow tablet gets.

## Speed on the 2017 Fire HD 10

| | Before | After |
|---|---|---|
| Moving one book along the shelf | 4–5 s | about 0.9 s |
| Shelf smoothness | about 8 fps | usually 42–46 fps |
| Page turns | 1–5 fps | about 17 fps |

## Known limits

- Opening a book takes about 2 seconds, and about 4 the first time.
- A book that needs more memory than the tablet has can close the app. After that happens twice, the app skips that book.
- Android 11 and newer don't let any app have the whole Download folder. Put your books in a folder of their own, such as Books.
- Tried on the 2017 Fire HD 10 only. The changes for newer Android versions (up to 16) have not been tried on a device yet.

## Licence

[MIT](LICENSE). Fonts and libraries keep their own licences: see `reader/fonts/`, `reader/assets/type/LICENSES.txt` and `reader/vendor/`.
