// TableServe Waiter — offline queue (pure Kotlin, no Android imports).
// When Wi-Fi drops, orders a waiter takes are stored as JSON in a file and
// synced (in order) when the cloud answers again. Same idea as the Windows
// desktop plan in ARCHITECTURE.md: offline is a fallback, live is the norm.
// A queued order is NEVER silently dropped: sync keeps it and counts attempts
// until the server accepts it (201) or the waiter deletes it from the queue.
package com.tableserve.waiter.core

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import java.io.File
import java.util.UUID

data class PendingOrder(
    val localId: String = UUID.randomUUID().toString(),
    val tableCode: String,
    val items: List<NewOrderItem>,
    val guestName: String = "",
    val notes: String = "",
    val createdAtEpochMs: Long = System.currentTimeMillis(),
    val attempts: Int = 0,
) {
    val subtotal: Int get() = items.sumOf { it.lineTotal }
}

interface OfflineQueueStore {
    fun all(): List<PendingOrder>
    fun add(order: PendingOrder)
    fun remove(localId: String)
    fun update(order: PendingOrder)
    fun clear()
}

/** JSON-file implementation. On Android the app passes a file under filesDir;
 *  on the JVM the tests pass a temp-dir file. One file, whole-queue rewrites —
 *  the queue is small (a shift's worth of orders at most). */
class FileOfflineQueueStore(private val file: File) : OfflineQueueStore {
    private val gson = Gson()
    private val listType = object : TypeToken<List<PendingOrder>>() {}

    override fun all(): List<PendingOrder> {
        if (!file.exists()) return emptyList()
        return try {
            gson.fromJson<List<PendingOrder>>(file.readText(), listType.type) ?: emptyList()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun save(orders: List<PendingOrder>) {
        file.parentFile?.mkdirs()
        file.writeText(gson.toJson(orders))
    }

    override fun add(order: PendingOrder) = save(all() + order)
    override fun remove(localId: String) = save(all().filter { it.localId != localId })
    override fun update(order: PendingOrder) =
        save(all().map { if (it.localId == order.localId) order else it })
    override fun clear() = save(emptyList())
}

data class SyncResult(val synced: Int, val failed: Int, val errors: List<String> = emptyList())

/** Pushes queued orders to the cloud, oldest first. Returns what synced. */
class OfflineQueueSync(
    private val api: TableServeApi,
    private val store: OfflineQueueStore,
) {
    fun syncAll(): SyncResult {
        var synced = 0
        var failed = 0
        val errors = mutableListOf<String>()
        for (pending in store.all()) {
            try {
                api.createOrder(pending.tableCode, pending.items, pending.guestName, pending.notes)
                store.remove(pending.localId)
                synced++
            } catch (e: Exception) {
                failed++
                errors.add("${pending.tableCode}: ${e.message}")
                store.update(pending.copy(attempts = pending.attempts + 1))
            }
        }
        return SyncResult(synced, failed, errors)
    }
}
