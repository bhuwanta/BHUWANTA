package com.bhuwanta.caller

import android.media.MediaMetadataRetriever
import android.os.Environment
import java.io.File

/** Finds the files the phone's own call recorder saved. Every brand uses a different folder. */
object Recordings {
    private val MIME = mapOf("m4a" to "audio/mp4", "mp4" to "audio/mp4", "aac" to "audio/aac", "mp3" to "audio/mpeg", "amr" to "audio/amr",
        "3gp" to "audio/3gpp", "3gpp" to "audio/3gpp", "ogg" to "audio/ogg", "opus" to "audio/ogg", "wav" to "audio/wav")
    fun mime(f: File) = MIME[f.extension.lowercase()]

    // Other apps' folders: never opened, so voice notes and music are not mistaken for calls.
    private val SKIP = setOf("android", "dcim", "pictures", "movies", "whatsapp", "whatsapp business", "telegram", "ringtones", "alarms", "notifications", "podcasts", "audiobooks")
    private val CALL_FOLDER = Regex("call|phonerecord", RegexOption.IGNORE_CASE)

    /** Audio written since [from], newest folders included, skipping what was already sent. */
    fun since(from: Long, sent: Set<String>): List<Matcher.Audio> {
        val root = Environment.getExternalStorageDirectory()
        return root.walkTopDown().maxDepth(6)
            .onEnter { d -> d == root || (!(d.parentFile == root && d.name.lowercase() in SKIP) && !(d.name.startsWith(".") && d.parentFile == root)) }
            .filter { it.isFile && mime(it) != null && it.lastModified() >= from && it.length() > 0 && it.path !in sent }
            .map { Matcher.Audio(it.path, it.lastModified(), length(it), CALL_FOLDER.containsMatchIn(it.parent!!.removePrefix(root.path))) }
            .toList()
    }

    private fun length(f: File): Long? = MediaMetadataRetriever().run {
        try { setDataSource(f.path); extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() } catch (_: Exception) { null } finally { release() }
    }

    /** The recorder has finished writing: the size holds still. */
    fun settled(f: File): Boolean {
        val size = f.length()
        if (System.currentTimeMillis() - f.lastModified() < 1500) return false
        Thread.sleep(1000)
        return size > 0 && f.length() == size
    }
}
