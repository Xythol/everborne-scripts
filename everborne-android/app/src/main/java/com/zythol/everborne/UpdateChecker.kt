package com.zythol.everborne

import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Environment
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

private data class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String
)

object UpdateChecker {

    private const val VERSION_JSON_URL =
        "https://raw.githubusercontent.com/Xythol/everborne-scripts/master/version.json"

    suspend fun check(activity: Activity) {
        val info = fetchUpdateInfo() ?: return
        if (info.versionCode <= BuildConfig.VERSION_CODE) return

        withContext(Dispatchers.Main) {
            AlertDialog.Builder(activity)
                .setTitle("Update Available")
                .setMessage("Version ${info.versionName} is available. Download and install now?")
                .setPositiveButton("Update") { _, _ -> startDownload(activity, info) }
                .setNegativeButton("Later", null)
                .show()
        }
    }

    private suspend fun fetchUpdateInfo(): UpdateInfo? = withContext(Dispatchers.IO) {
        try {
            val conn = URL(VERSION_JSON_URL).openConnection() as HttpURLConnection
            conn.setRequestProperty("User-Agent", "EverborneAndroid/${BuildConfig.VERSION_NAME}")
            conn.connect()
            if (conn.responseCode != HttpURLConnection.HTTP_OK) return@withContext null
            val json = JSONObject(conn.inputStream.bufferedReader().readText())
            UpdateInfo(
                versionCode = json.getInt("versionCode"),
                versionName = json.getString("versionName"),
                apkUrl = json.getString("apkUrl")
            )
        } catch (e: Exception) {
            null
        }
    }

    private fun startDownload(activity: Activity, info: UpdateInfo) {
        // Delete any previous partial download
        val apkName = "everborne-update.apk"
        val destDir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        File(destDir, apkName).takeIf { it.exists() }?.delete()

        val request = DownloadManager.Request(Uri.parse(info.apkUrl))
            .setTitle("Everborne Update")
            .setDescription("Downloading v${info.versionName}…")
            .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, apkName)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)

        val dm = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val downloadId = dm.enqueue(request)

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
                if (id != downloadId) return
                activity.unregisterReceiver(this)

                val apkFile = File(destDir, apkName)
                if (!apkFile.exists()) return

                val uri = FileProvider.getUriForFile(
                    activity,
                    "${activity.packageName}.fileprovider",
                    apkFile
                )
                activity.startActivity(
                    Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            }
        }

        ContextCompat.registerReceiver(
            activity,
            receiver,
            IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }
}
