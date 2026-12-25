package com.ohmynaa.pustakam

import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.OpenableColumns
import android.util.Base64
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Reserved by Android for pages that come out of an app; nothing is ever fetched from it. */
private const val HOST = "appassets.androidplatform.net"
private const val HOME = "https://$HOST/index.html"

/** Before Android 6 the system's picker keeps the tablet's own storage out of sight unless asked. */
private const val SHOW_STORAGE = "android.content.extra.SHOW_ADVANCED"
private val BOOK = Regex("""\.(pdf|epub|txt|md)$""", RegexOption.IGNORE_CASE)

private const val PICK_FILES = 1
private const val PICK_FOLDER = 2
private const val SAVE_AS = 3

/** Under this much memory (a 6 GB tablet reports some 5.5) the drawing is the lighter one. */
private const val PLENTY = 5_000_000_000L

/** Pustakam (static/pustakam) on a tablet: the pages are in the app, the books in its own storage. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var frame: FrameLayout

    /** Lighter drawing: the files in slow/ go before those in web/. Stays as it is until the app starts again. */
    private var slow = false
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    /** Documents the page may read, by the number in /doc/<number>. */
    private val docs = ConcurrentHashMap<Int, Uri>()
    private val nextDoc = AtomicInteger(1)

    /** A book opened from another app, until the page is ready for it. */
    private var waiting: Uri? = null
    private var ready = false

    private var saveUri: Uri? = null
    private var saveTo: OutputStream? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        if (savedInstanceState == null) waiting = bookIn(intent)
        slow = isSlow()
        frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        setContentView(frame, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // From Android 15 on a window goes on behind the bars, the camera and the keyboard: the page stays clear of them.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) frame.setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
        // (Android 16 no longer calls onBackPressed)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        show()
    }

    /** Old, short of memory, or seen to be slow (tablet.js measures it). */
    private fun isSlow(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPreferences(MODE_PRIVATE).getBoolean("slow", false)) return true
        val memory = ActivityManager.MemoryInfo().also { getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        return memory.totalMem < PLENTY
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun show() {
        ready = false
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true // (files from the picker)
            textZoom = 100
        }
        web.isVerticalScrollBarEnabled = false
        web.webViewClient = Pages()
        web.webChromeClient = Picker()
        web.addJavascriptInterface(Bridge(), "PustakamNative")
        frame.addView(web, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        web.loadUrl(HOME)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        waiting = bookIn(intent) ?: return
        if (ready) giveWaiting()
    }

    private fun bookIn(intent: Intent): Uri? = intent.data?.takeIf { intent.action == Intent.ACTION_VIEW && it.scheme == "content" }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onDestroy() {
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    @SuppressLint("GestureBackNavigation") // (Android 12 and older; newer ones go through the dispatcher, see onCreate)
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = back()

    private fun back() {
        if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
    }

    // ---- the pages

    private inner class Pages : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            if (url.host != HOST) return null
            val path = url.path.orEmpty().trimStart('/')
            return try {
                if (path.startsWith("doc/")) {
                    val uri = docs[path.removePrefix("doc/").toIntOrNull()] ?: return missing()
                    answer("application/octet-stream", contentResolver.openInputStream(uri) ?: return missing())
                } else {
                    if (".." in path.split('/')) return missing()
                    answer(typeOf(path), page(path.ifEmpty { "index.html" }))
                }
            } catch (_: IOException) {
                missing()
            } catch (_: SecurityException) {
                missing() // (the permission for it ended)
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = leaves(request.url)

        @Deprecated("Deprecated in Java") // (what Android 5 and 6 call)
        override fun shouldOverrideUrlLoading(view: WebView, url: String) = leaves(Uri.parse(url))

        private fun leaves(url: Uri): Boolean {
            if (url.host == HOST) return false
            // A link in a book: in the browser.
            if (url.scheme in listOf("https", "http", "mailto")) start(Intent(Intent.ACTION_VIEW, url))
            return true
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // Out of memory: everything is saved as you go, so begin again instead of closing.
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            show()
            return true
        }
    }

    private fun page(path: String): java.io.InputStream {
        if (slow) try {
            return assets.open("slow/$path")
        } catch (_: IOException) {
            // (the same for every tablet)
        }
        return assets.open("web/$path")
    }

    private fun answer(type: String, body: java.io.InputStream) =
        WebResourceResponse(type, if (type.startsWith("text/") || type.endsWith("json")) "utf-8" else null, 200, "OK", mapOf("Cache-Control" to "no-store"), body)

    private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun typeOf(path: String) = when (path.substringAfterLast('.', "html").lowercase()) {
        "html" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "txt", "md" -> "text/plain"
        "json" -> "application/json"
        "webmanifest" -> "application/manifest+json"
        "webp" -> "image/webp"
        "png" -> "image/png"
        "svg" -> "image/svg+xml"
        "woff2" -> "font/woff2"
        "ttf" -> "font/ttf"
        "wasm" -> "application/wasm"
        else -> "application/octet-stream"
    }

    // ---- choosing and saving files

    private inner class Picker : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                .putExtra(SHOW_STORAGE, true)
            if (!start(pick, PICK_FILES)) {
                fileCallback = null
                return false
            }
            return true
        }
    }

    private fun start(intent: Intent, code: Int = -1): Boolean = try {
        startActivityForResult(intent, code)
        true
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(this, "This tablet has no app for that", Toast.LENGTH_LONG).show()
        false
    }

    /** What the page can ask for. Only our own pages are ever loaded, so only they can. */
    private inner class Bridge {
        @JavascriptInterface
        fun ready() = runOnUiThread {
            ready = true
            giveWaiting()
        }

        @JavascriptInterface
        fun isSlow(): Boolean = slow

        @JavascriptInterface
        fun foundSlow() = getPreferences(MODE_PRIVATE).edit().putBoolean("slow", true).apply()

        /**
         * The book being taken in ("": none), written down at once: one too big for the tablet's memory takes the whole
         * app with it (before Android 8 that can't be caught), and is passed over once that has happened twice.
         */
        @SuppressLint("ApplySharedPref")
        @JavascriptInterface
        fun trying(book: String) {
            getPreferences(MODE_PRIVATE).edit().putString("trying", book).commit()
        }

        @JavascriptInterface
        fun tooBig(): String {
            val kept = getPreferences(MODE_PRIVATE)
            val list = JSONArray(kept.getString("tooBig", "[]"))
            val fatal = kept.getString("trying", "").orEmpty()
            if (fatal.isNotEmpty()) {
                // (once may be the fault of the books before it, which had filled the memory: it gets a second try)
                val again = kept.getString("failedOnce", "") == fatal
                if (again) list.put(fatal)
                kept.edit().putString("tooBig", list.toString()).putString("failedOnce", if (again) "" else fatal).putString("trying", "").apply()
            }
            return list.toString()
        }

        /** While books come in the screen stays on: the page stands still once it is off. */
        @JavascriptInterface
        fun stayAwake(on: Boolean) = runOnUiThread { web.keepScreenOn = on }

        @JavascriptInterface
        fun pickFolder() {
            // Old tablets: the folders with books in them, by name. (The permission is theirs from installing.)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) thread {
                val found = Environment.getExternalStorageDirectory().listFiles().orEmpty()
                    .filter { it.isDirectory && !it.name.startsWith(".") && it.name != "Android" }
                    .map { it to booksIn(it) }.filter { it.second.isNotEmpty() }.sortedBy { it.first.name.lowercase() }
                runOnUiThread { if (found.isEmpty()) systemFolder() else choose(found) }
            } else runOnUiThread { systemFolder() }
        }

        @JavascriptInterface
        fun saveAs(name: String, type: String) = runOnUiThread {
            val ask = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name)
            if (!start(ask, SAVE_AS)) call("pustakamSave", "false")
        }

        @JavascriptInterface
        fun savePiece(base64: String): Boolean = try {
            saveTo!!.write(Base64.decode(base64, Base64.DEFAULT))
            true
        } catch (_: IOException) {
            false
        }

        /** Not whole: what was written is taken away again. */
        @JavascriptInterface
        fun saveEnd(whole: Boolean): Boolean {
            val closed = runCatching { saveTo?.close() }.isSuccess
            if (!whole || !closed) saveUri?.let { runCatching { DocumentsContract.deleteDocument(contentResolver, it) } }
            saveTo = null
            saveUri = null
            return whole && closed
        }
    }

    private fun systemFolder() {
        // Opens on Books, where a computer puts them.
        val books = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Books")
        start(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).putExtra("android.provider.extra.INITIAL_URI", books).putExtra(SHOW_STORAGE, true), PICK_FOLDER)
    }

    private fun booksIn(folder: File): List<File> =
        folder.walkTopDown().onEnter { !it.name.startsWith(".") }.filter { it.isFile && BOOK.containsMatchIn(it.name) }.toList()

    private fun choose(found: List<Pair<File, List<File>>>) {
        if (isFinishing) return
        val names = found.map { (f, books) -> "${f.name}  (${books.size})" } + "Another folder…"
        AlertDialog.Builder(this).setTitle("Add a folder").setItems(names.toTypedArray()) { _, i ->
            val (folder, books) = found.getOrNull(i) ?: return@setItems systemFolder()
            val out = JSONArray()
            for (b in books) out.put(entry(Uri.fromFile(b), b.name, null, b.length()).put("path", "${folder.name}/${b.relativeTo(folder).path}"))
            call("pustakamFolder", out.toString())
        }.setNegativeButton(android.R.string.cancel, null).show()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        val uri = data?.data?.takeIf { result == RESULT_OK }
        when (code) {
            PICK_FILES -> {
                val clip = data?.clipData
                val uris = when {
                    result != RESULT_OK -> null
                    clip != null -> Array(clip.itemCount) { clip.getItemAt(it).uri }
                    uri != null -> arrayOf(uri)
                    else -> null
                }
                fileCallback?.onReceiveValue(uris)
                fileCallback = null
            }
            PICK_FOLDER -> if (uri != null) thread {
                val found = try {
                    list(uri)
                } catch (e: Exception) { // (a provider may throw anything)
                    runOnUiThread { Toast.makeText(this, "That folder could not be read", Toast.LENGTH_LONG).show() }
                    return@thread
                }
                runOnUiThread { call("pustakamFolder", found.toString()) }
            }
            SAVE_AS -> {
                saveUri = uri
                saveTo = uri?.let { runCatching { contentResolver.openOutputStream(it) }.getOrNull() }
                call("pustakamSave", (saveTo != null).toString())
            }
        }
    }

    /** Every file under a chosen folder, with its path from that folder on. */
    private fun list(tree: Uri): JSONArray {
        val out = JSONArray()
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE)
        fun walk(id: String, path: String) {
            contentResolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), columns, null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val name = c.getString(1) ?: continue
                    if (c.getString(2) == Document.MIME_TYPE_DIR) walk(c.getString(0), "$path/$name")
                    else out.put(entry(DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)), name, c.getString(2), c.getLong(3)).put("path", "$path/$name"))
                }
            }
        }
        val root = DocumentsContract.getTreeDocumentId(tree)
        walk(root, root.substringAfterLast('/').substringAfterLast(':').ifEmpty { "Books" })
        return out
    }

    private fun entry(uri: Uri, name: String, type: String?, size: Long): JSONObject {
        val id = nextDoc.getAndIncrement()
        docs[id] = uri
        return JSONObject().put("id", id).put("name", name).put("type", type.orEmpty()).put("size", size)
    }

    private fun giveWaiting() {
        val uri = waiting ?: return
        waiting = null
        val type = runCatching { contentResolver.getType(uri) }.getOrNull()
        var name = if (type == "application/epub+zip") "Book.epub" else "Book.pdf"
        var size = 0L
        runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0) ?: name
                    size = c.getLong(1)
                }
            }
        }
        call("pustakamFiles", JSONArray().put(entry(uri, name, type, size)).toString())
    }

    private fun call(fn: String, json: String) = web.evaluateJavascript("window.$fn && window.$fn($json)", null)
}
