// TableServe Waiter — billing maths + PKR formatting (pure Kotlin, unit-tested).
// The split rules mirror server/index.js POST /bills exactly, so the tablet's
// preview always matches what the server will record.
package com.tableserve.waiter.core

import java.text.NumberFormat
import java.util.Locale

/** "Rs 1,250" — en-PK grouping, same as the server's fmtRs. */
fun formatRs(amount: Int): String =
    "Rs " + NumberFormat.getIntegerInstance(Locale("en", "PK")).format(amount)

/** Tip from a percentage of the subtotal (server rounds the same way). */
fun tipFromPct(subtotal: Int, tipPct: Int): Int =
    Math.round(subtotal * (tipPct.toDouble()) / 100).toInt()

/**
 * Equal split: floor(total / people) each, the last person takes the remainder
 * (server: `i === nPeople - 1 ? total - base * (nPeople - 1) : base`).
 */
fun splitEqual(total: Int, people: Int): List<Int> {
    val n = maxOf(1, people)
    val base = total / n
    return List(n) { i -> if (i == n - 1) total - base * (n - 1) else base }
}

/**
 * By-item split: each person's share is their items' value, plus their share of
 * the tip in proportion to that value (server: `amt + round(tip * amt / assigned)`).
 * Items nobody claimed fall back to an equal split (server behaviour when
 * `assigned === 0`).
 */
fun splitByItem(
    items: List<OrderItem>,
    assignments: Map<Int, Int>, // order-item id -> person number (1-based)
    people: Int,
    tip: Int,
): List<Int> {
    val n = maxOf(1, people)
    val per = IntArray(n)
    for (item in items) {
        val person = assignments[item.id] ?: continue
        if (person in 1..n) per[person - 1] += item.lineTotal
    }
    val assigned = per.sum()
    if (assigned == 0) return splitEqual(items.sumOf { it.lineTotal } + tip, n)
    return per.map { amt -> amt + Math.round(tip * amt.toDouble() / assigned).toInt() }
}

/** Custom split: amounts must add up to the total exactly (server enforces this). */
fun validateCustomSplit(amounts: List<Int>, total: Int): Boolean =
    amounts.sum() == total

/** Per-person amounts for the receipt preview, whatever the split type. */
fun previewSplit(
    splitType: String,
    order: Order,
    people: Int,
    assignments: Map<Int, Int>,
    customAmounts: List<Int>,
    tip: Int,
): List<SplitDetail> {
    val total = order.subtotal + tip
    return when (splitType) {
        SplitTypes.EQUAL -> splitEqual(total, people).mapIndexed { i, a -> SplitDetail(i + 1, a) }
        SplitTypes.BY_ITEM -> splitByItem(order.items, assignments, people, tip)
            .mapIndexed { i, a -> SplitDetail(i + 1, a) }
        SplitTypes.CUSTOM -> customAmounts.mapIndexed { i, a -> SplitDetail(i + 1, a) }
        else -> splitEqual(total, people).mapIndexed { i, a -> SplitDetail(i + 1, a) }
    }
}
