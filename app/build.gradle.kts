plugins {
    id("com.android.application")
}

/**
 * Puts the reader in the app: `web/`, with the few changes every tablet needs, and `slow/`, the files a slow tablet gets
 * instead of the ones in `web/` (MainActivity chooses). A change that no longer fits stops the build.
 */
abstract class BundleReader : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val site: DirectoryProperty

    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val ours: DirectoryProperty

    @get:OutputDirectory
    abstract val out: DirectoryProperty

    @TaskAction
    fun bundle() {
        val root = out.get().asFile.apply { deleteRecursively() }
        val web = root.resolve("web")
        val slow = root.resolve("slow")
        site.get().asFile.copyRecursively(web)
        ours.get().asFile.copyRecursively(web, overwrite = true)
        // Offline already; and what needs the website stays out.
        for (f in listOf("sw.js", "ohmynaa.js", "share.js", "link.js", "article.js")) check(web.resolve(f).delete()) { "$f is gone" }

        val index = web.resolve("index.html")
        var html = index.readText()
        fun swap(from: String, to: String) {
            check(html.split(from).size == 2) { "index.html: expected once: $from" }
            html = html.replace(from, to)
        }
        swap("""<script type="module" src="ohmynaa.js"></script>""", """<script type="module" src="tablet.js"></script>""")
        swap("""<link rel="stylesheet" href="ohmynaa.css">""", """<link rel="stylesheet" href="ohmynaa.css"><link rel="stylesheet" href="tablet.css">""")
        swap("Add a PDF, EPUB, text file or a link to an article, and it becomes", "Add a PDF, EPUB or text file, or your whole Books folder, and it becomes")
        index.writeText(html)

        // color-mix() is from Chromium 111; in a style attribute there is nothing to fall back to.
        val room = web.resolve("js/ui-room.js")
        val mix = "color-mix(in srgb,\${glow(D.warmth[1])},#fff 45%)"
        room.readText().let { js ->
            check(js.split(mix).size == 2) { "ui-room.js: the warmth slider changed" }
            room.writeText(js.replace(mix, "\${glow(D.warmth[1])}"))
        }

        /** Changes a file, in `web/` or for slow tablets only. */
        fun change(file: String, vararg swaps: Pair<String, String>, to: File = slow) {
            val f = to.resolve("js/$file")
            var t = (if (f.exists()) f else web.resolve("js/$file")).readText()
            for ((was, now) in swaps) {
                check(t.split(was).size == 2) { "$file: expected once: $was" }
                t = t.replace(was, now)
            }
            f.parentFile.mkdirs()
            f.writeText(t)
        }

        // The shelf answers sooner.
        change("shelf.js",
            "this.dragging ? 0.06 : this.gliding ? 0.22 : 0.12" to "this.dragging ? 0.03 : this.gliding ? 0.13 : 0.08",
            "this.gliding ? 0.36 : this.dragging ? 0.12 : 0.2" to "this.gliding ? 0.17 : this.dragging ? 0.08 : 0.12",
            "this.rowV, 0.26, dt" to "this.rowV, 0.15, dt",
            "gone > 4 * dt" to "gone > 1e-4", to = web)

        // ---- From here on: for slow tablets (and pdfdoc.js and PDF.js, for all).

        // The page's shader, in a version an old tablet can draw (page.glsl).
        val js = web.resolve("js/bookmats.js").readText()
        val from = js.indexOf("void main() {\n#ifdef AIR\n  bool front = gl_FrontFacing;")
        val to = js.indexOf("`,\n    side: THREE.DoubleSide,\n    // (a leaf just lifted", from)
        check(from > 0 && to > from) { "bookmats.js: the page's shader changed" }
        val plain = web.resolve("page.glsl")
        slow.resolve("js").mkdirs()
        slow.resolve("js/bookmats.js").writeText(js.substring(0, from) + plain.readText().trimEnd() + js.substring(to))
        plain.delete()

        // A turning leaf's shadow: from 27 lights instead of 85, each counting for more (together still all of the light).
        change("airleaf.js",
            "const KEYS = 51;" to "const KEYS = 17;",
            "const FLAMES = 17;" to "const FLAMES = 5;",
            "vec3(5.0 / 255.0, 0.0, 0.0)" to "vec3(15.0 / 255.0, 0.0, 0.0)",
            "vec3(0.0, 15.0 / 255.0, 0.0)" to "vec3(0.0, 51.0 / 255.0, 0.0)",
            "vec3(0.0, 0.0, 15.0 / 255.0)" to "vec3(0.0, 0.0, 51.0 / 255.0)")

        // A quicker turn, for a tablet that draws fewer pictures of it.
        change("turning.js", "const TURN = 0.82;" to "const TURN = 0.6;")

        // Books on the move are drawn plainly (`quick`, set by tablet.js): lit at their corners instead of at every pixel,
        // without relief, wear or foil. At rest they are drawn as on the website.
        change("roomlight.js", "export const roomLight = {" to "export const roomLight = {\n  quick: { value: 0 },")
        change("binding.js",
            "varying vec4 vClip;\n#endif\nvoid main() {\n  vec4 w =" to
                "varying vec4 vClip;\n#endif\n#ifdef QUICK\nuniform float quick;\nvarying vec3 vE;\n\${ROOM_LIGHT_GLSL}\n#endif\nvoid main() {\n  vec4 w =",
            "  vOcc = folioOcc;\n" to
                "  vOcc = folioOcc;\n#ifdef QUICK\n  vE = vec3(0.0);\n  if (quick > 0.5) {\n    vec2 gate;\n    vec3 glint;\n    vec3 n = normalize(vN);\n    vE = roomLightAt(vP, n, n, normalize(cameraPosition - vP), 0.8, gate, glint) * (1.0 - folioOcc);\n  }\n#endif\n",
            "void main() {\n  vec3 N = normalize(vN);" to
                "#ifdef QUICK\nuniform float quick;\nvarying vec3 vE;\n#endif\nvoid main() {\n#ifdef QUICK\n  if (quick > 0.5) {\n    vec3 b = tint * texture2D(art, vUv * artRepeat).rgb;\n#ifdef TINTED\n    b *= vTint;\n#endif\n    b *= 1.0 + (texture2D(skin, vUv * face / tile, 0.7).b - 0.5) * 2.0 * feel.y;\n    gl_FragColor = vec4(folioOut((b + 0.01) * vE), opacity);\n    return;\n  }\n#endif\n  vec3 N = normalize(vN);",
            "...(ground && { GROUND: 1 })," to "...(ground && { GROUND: 1 }), ...(!ground && !byThePage && { QUICK: 1 }),")

        // … and have corners enough for the soft shade of the book beside them (or it would come and go as they start and stop).
        change("book3d.js",
            "for (const f of [0, 0.035, 0.965, 1]) rows.push({ kind: 'out', f });" to
                "for (const f of [0, 0.035, 0.08, 0.14, 0.22, 0.32, 0.42, 0.52, 0.62, 0.7, 0.77, 0.83, 0.88, 0.925, 0.965, 1]) rows.push({ kind: 'out', f });",
            "      outline.push({ cx, cy, r, dx: Math.cos(a), dy: Math.sin(a) });\n    }\n" to
                """      outline.push({ cx, cy, r, dx: Math.cos(a), dy: Math.sin(a) });
    }
    // (along the straight edge to the next corner)
    const [nx, ny] = corners[(corners.findIndex((c) => c[0] === sx && c[1] === sy) + 1) % 4];
    const nr = nx === fore ? BOARD_RC : BOARD_RS;
    const o = outline[outline.length - 1];
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      outline.push({ cx: cx + (nx * (W / 2 - nr) - cx) * t, cy: cy + (ny * (H / 2 - nr) - cy) * t, r: r + (nr - r) * t, dx: o.dx, dy: o.dy });
    }
""",
            """    const s0 = pos.length / 3;
    for (let i = 0; i < N; i++) {
      const [x, y] = at(outline[i], inset);
      pos.push(x, y, z);
      nor.push(0, 0, nz);
      uv.push(...uvf(x, y));
    }
    for (let i = 0; i < N - 1; i++) {
      if (flip) list.push(c, s0 + i + 1, s0 + i);
      else list.push(c, s0 + i, s0 + i + 1);
    }
""" to """    // (in rings, closer together toward the edge)
    const rings = list === groups[2] ? [0.3, 0.55, 0.75, 0.9, 1] : [1];
    rings.forEach((s, j) => {
      const s0 = pos.length / 3;
      for (let i = 0; i < N; i++) {
        const [x, y] = at(outline[i], inset).map((v) => v * s);
        pos.push(x, y, z);
        nor.push(0, 0, nz);
        uv.push(...uvf(x, y));
      }
      for (let i = 0; i < N - 1; i++) {
        const tri = j ? [s0 - N + i, s0 + i, s0 + i + 1, s0 - N + i, s0 + i + 1, s0 - N + i + 1] : [c, s0 + i, s0 + i + 1];
        for (let q = 0; q < tri.length; q += 3) list.push(tri[q], tri[q + (flip ? 2 : 1)], tri[q + (flip ? 1 : 2)]);
      }
    });
""")

        // Fewer books are kept ready, and the shelf's shade is worked out coarsely whenever it moves.
        change("shelf.js",
            "const BUILD_NEAR = 14;" to "const BUILD_NEAR = 10;",
            "const BUILD_FAR = 22;" to "const BUILD_FAR = 15;",
            "const BUILD_PER_FRAME = 2;" to "const BUILD_PER_FRAME = 1;")
        change("stage.js", "(this.rush ? 2 : 1)" to "(this.rush ? 4 : 1)")

        // A page being drawn goes on in slices: each waits while a leaf turns (tablet.js).
        val pdf = web.resolve("js/pdfdoc.js")
        val whole = "const draw = () => page.render({ canvasContext: ctx, viewport: vp, intent: 'display', annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;"
        pdf.readText().let { t ->
            check(t.split(whole).size == 2) { "pdfdoc.js: how a page is drawn changed" }
            pdf.writeText(t.replace(whole, whole.replace("page.render(", "{\n    const task = page.render(").replace(").promise;", ");\n    task.onContinue = (go) => (window.pustakamWhenStill ? window.pustakamWhenStill(go) : go());\n    return task.promise;\n  };")))
        }

        // PDF.js expects a browser from 2024; a Fire's may be older. (Its worker has globals of its own.)
        val compat = web.resolve("compat.js").readText()
        for (f in listOf("pdf.min.mjs", "pdf.worker.min.mjs")) web.resolve("vendor/pdfjs/$f").apply { writeText(compat + "\n" + readText()) }
        web.resolve("compat.js").delete()
    }
}

android {
    namespace = "com.ohmynaa.pustakam"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }
    defaultConfig {
        applicationId = "com.ohmynaa.pustakam"
        minSdk = 22 // (Fire OS 5: the 2017 Fire HD 10, whose web view stops at Chromium 108)
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

androidComponents {
    onVariants { variant ->
        val task = tasks.register<BundleReader>("bundleReader${variant.name.replaceFirstChar(Char::uppercase)}") {
            site.set(rootProject.layout.projectDirectory.dir(providers.gradleProperty("reader").getOrElse("reader")))
            ours.set(layout.projectDirectory.dir("src/main/web"))
        }
        variant.sources.assets?.addGeneratedSourceDirectory(task, BundleReader::out)
    }
}
