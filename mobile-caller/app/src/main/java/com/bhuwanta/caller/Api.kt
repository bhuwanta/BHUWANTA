package com.bhuwanta.caller

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/** The CRM no longer knows this phone. */
class UnpairedException : IOException("unpaired")

object Api {
    class Reply(val code: Int, val body: JSONObject) { val ok get() = code in 200..299 }

    fun post(path: String, body: JSONObject, server: String = Store.server, token: String? = Store.token): Reply {
        val c = URL("$server/api/phone/$path").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.connectTimeout = 10_000; c.readTimeout = 30_000; c.doOutput = true
            c.instanceFollowRedirects = false // the token goes to our own server and nowhere else
            c.setRequestProperty("Content-Type", "application/json")
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            // Only our own "unpaired" answer counts, not a 401 from something in between.
            if (code == 401 && json.optString("error") == "unpaired") throw UnpairedException()
            if (code in 200..299) Store.lastContact = System.currentTimeMillis()
            return Reply(code, json)
        } finally { c.disconnect() }
    }

    enum class Upload { DONE, RETRY, NEW_LINK }

    /** Sends the file straight to Google Drive with its one-time link, carrying on from where it stopped. */
    fun upload(link: String, file: File, mime: String, stopped: () -> Boolean): Upload {
        val size = file.length()
        val from = open(link, "bytes */$size", 0).run {
            try {
                when (responseCode) {
                    200, 201 -> return Upload.DONE
                    308 -> getHeaderField("Range")?.substringAfterLast('-')?.toLongOrNull()?.plus(1) ?: 0L
                    404, 410 -> return Upload.NEW_LINK // links last a week
                    else -> return Upload.RETRY
                }
            } finally { disconnect() }
        }
        val c = open(link, "bytes $from-${size - 1}/$size", size - from, mime)
        try {
            c.outputStream.use { out ->
                RandomAccessFile(file, "r").use { f ->
                    f.seek(from)
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (stopped()) return Upload.RETRY
                        val n = f.read(buf); if (n < 0) break
                        out.write(buf, 0, n)
                    }
                }
            }
            return when (c.responseCode) { 200, 201 -> Upload.DONE; 404, 410 -> Upload.NEW_LINK; else -> Upload.RETRY }
        } finally { c.disconnect() }
    }

    private fun open(link: String, range: String, length: Long, mime: String? = null) = (URL(link).openConnection() as HttpURLConnection).apply {
        requestMethod = "PUT"; connectTimeout = 15_000; readTimeout = 60_000; doOutput = true; instanceFollowRedirects = false
        setFixedLengthStreamingMode(length)
        setRequestProperty("Content-Range", range)
        if (mime != null) setRequestProperty("Content-Type", mime)
        if (length == 0L) outputStream.close()
    }
}
