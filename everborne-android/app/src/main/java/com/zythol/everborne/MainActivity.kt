package com.zythol.everborne

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private var refreshTimeoutJob: Job? = null

    private val scriptUrl = "https://raw.githubusercontent.com/Xythol/everborne-scripts/master/everborne.js"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webview)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        swipeRefresh.setOnRefreshListener {
            startRefreshTimeout()
            webView.reload()
        }

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            // Uncomment to force the game to render its desktop layout on small screens:
            // userAgentString = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        }

        webView.webChromeClient = WebChromeClient()

        webView.webViewClient = object : WebViewClient() {
            private var injected = false

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                injected = false
            }

            override fun onPageFinished(view: WebView, url: String) {
                stopRefreshing()
                if (injected) return
                injected = true
                injectScript(view)
            }

            override fun onReceivedError(
                view: WebView, request: WebResourceRequest, error: WebResourceError
            ) {
                if (request.isForMainFrame) stopRefreshing()
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl("https://www.everborne.com/play.php")
        }

        // Check for app updates in the background
        lifecycleScope.launch {
            UpdateChecker.check(this@MainActivity)
        }
    }

    private fun stopRefreshing() {
        refreshTimeoutJob?.cancel()
        refreshTimeoutJob = null
        swipeRefresh.isRefreshing = false
    }

    private fun startRefreshTimeout() {
        refreshTimeoutJob?.cancel()
        refreshTimeoutJob = lifecycleScope.launch {
            delay(15_000)
            swipeRefresh.isRefreshing = false
        }
    }

    private fun injectScript(view: WebView) {
        lifecycleScope.launch {
            try {
                val js = fetchScript()
                val version = parseVersion(js) ?: "unknown"
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@MainActivity,
                        "Script v$version loaded",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                view.evaluateJavascript(js, null)
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@MainActivity,
                        "Script failed to load: ${e.message}",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
    }

    private suspend fun fetchScript(): String = withContext(Dispatchers.IO) {
        try {
            val conn = URL(scriptUrl).openConnection() as HttpURLConnection
            conn.setRequestProperty("User-Agent", "EverborneAndroid/${BuildConfig.VERSION_NAME}")
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            conn.connect()
            if (conn.responseCode != HttpURLConnection.HTTP_OK) {
                throw Exception("Server returned HTTP ${conn.responseCode}")
            }
            conn.inputStream.bufferedReader().use { it.readText() }
        } catch (e: UnknownHostException) {
            throw Exception("No internet connection")
        } catch (e: SocketTimeoutException) {
            throw Exception("Connection timed out")
        } catch (e: Exception) {
            throw Exception(e.message ?: "Unknown error")
        }
    }

    private fun parseVersion(js: String): String? =
        Regex("""// @version\s+(\S+)""").find(js)?.groupValues?.get(1)

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }
}
