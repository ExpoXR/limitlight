package com.expoxr.limitlight.wear.data

import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotCodec
import java.io.File
import java.io.FileOutputStream
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * Crash-safe local cache for the last [Snapshot] received from the phone (mirrors Windows
 * `src/storage.js`): writes to a temp file, fsyncs, keeps a `.bak` copy, and restores from `.bak`
 * if the primary file is corrupt or truncated.
 *
 * Pure JVM (no Android classes) so it is directly unit-tested in JUnit.
 */
class SnapshotFileStore(private val dir: File) {
    private val primary: File get() = File(dir, FILE_NAME)
    private val backup: File get() = File(dir, "$FILE_NAME.bak")
    private val temp: File get() = File(dir, "$FILE_NAME.tmp")

    fun read(): Snapshot? {
        decodeFile(primary)?.let { return it }
        val restored = decodeFile(backup) ?: return null
        // Best-effort heal of the primary file from the intact backup.
        runCatching { writeAtomically(SnapshotCodec.encode(restored).toByteArray(Charsets.UTF_8)) }
        return restored
    }

    /** Validates and persists [rawJson]. Returns the decoded [Snapshot], or null if rejected. */
    fun writeJson(rawJson: String): Snapshot? {
        val bytes = rawJson.toByteArray(Charsets.UTF_8)
        if (bytes.size > Snapshot.MAX_BYTES) return null
        val decoded = SnapshotCodec.decode(rawJson) ?: return null
        writeAtomically(bytes)
        return decoded
    }

    fun clear() {
        primary.delete()
        backup.delete()
        temp.delete()
    }

    private fun decodeFile(file: File): Snapshot? {
        if (!file.isFile || file.length() > Snapshot.MAX_BYTES) return null
        val text = runCatching { file.readText(Charsets.UTF_8) }.getOrNull() ?: return null
        return SnapshotCodec.decode(text)
    }

    private fun writeAtomically(bytes: ByteArray) {
        if (!dir.exists()) dir.mkdirs()
        FileOutputStream(temp).use { out ->
            out.write(bytes)
            out.flush()
            out.fd.sync()
        }
        if (decodeFile(primary) != null) {
            runCatching {
                Files.copy(primary.toPath(), backup.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        }
        try {
            Files.move(
                temp.toPath(),
                primary.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE,
            )
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(temp.toPath(), primary.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    }

    companion object {
        private const val FILE_NAME = "snapshot.json"
    }
}
