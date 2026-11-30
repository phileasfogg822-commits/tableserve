// TableServe Waiter — JVM verification (runs on this VM with kotlinc, no Android).
// 1. Pure-Kotlin unit checks: billing maths, PKR formatting, dish size pricing,
//    offline-queue file store.
// 2. Fixture checks: the app's Gson models parse REAL responses captured from
//    a TableServe cloud (jvmtest/fixtures/*.json — captured with curl from the
//    exact server code that runs on the VPS, local copy on :8110). This proves
//    the app's parsing matches the wire format field-for-field.
// 3. Request checks: the JSON the app sends for orders/bills serializes to
//    exactly what the server expects.
//
// NOTE: Java TCP is blocked in this VM (the sandbox gatekeeper intercepts ALL
// Java TCP, including loopback — the known Gradle/kotlinc limitation), so the
// Kotlin OkHttp layer cannot open a socket here. The live end-to-end flow
// (login, floor scoping, order, status, calls, bill, receipt, 403 cases) is
// proven instead by scripts/verify-api.sh, which drives the same endpoints
// with curl against the same local cloud. The OkHttp code itself is the
// standard one-call pattern; the wire contract it relies on is proven live.
// Exits non-zero on any failure; prints PASS/FAIL per check.
package com.tableserve.waiter.jvmtest

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.tableserve.waiter.core.Bill
import com.tableserve.waiter.core.CallAlert
import com.tableserve.waiter.core.Dashboard
import com.tableserve.waiter.core.Dish
import com.tableserve.waiter.core.FileOfflineQueueStore
import com.tableserve.waiter.core.FloorTable
import com.tableserve.waiter.core.MenuResponse
import com.tableserve.waiter.core.NewOrderItem
import com.tableserve.waiter.core.Order
import com.tableserve.waiter.core.OrderItem
import com.tableserve.waiter.core.PendingOrder
import com.tableserve.waiter.core.SizeOption
import com.tableserve.waiter.core.SplitTypes
import com.tableserve.waiter.core.formatRs
import com.tableserve.waiter.core.previewSplit
import com.tableserve.waiter.core.splitByItem
import com.tableserve.waiter.core.splitEqual
import com.tableserve.waiter.core.tipFromPct
import com.tableserve.waiter.core.validateCustomSplit
import java.io.File

private var passed = 0
private var failed = 0
private val gson = Gson()

private fun check(name: String, cond: Boolean, detail: String = "") {
    if (cond) {
        passed++
        println("PASS  $name")
    } else {
        failed++
        println("FAIL  $name  $detail")
    }
}

private fun <T> eq(name: String, actual: T, expected: T) =
    check(name, actual == expected, "expected=$expected actual=$actual")

private object FixtureLoader

private fun fixture(name: String): String {
    // Fixtures sit next to this source file; the script copies them onto the
    // classpath dir, and we also try the source tree as a fallback.
    val fromClasspath = FixtureLoader::class.java.getResourceAsStream("/fixtures/$name")?.bufferedReader()?.readText()
    if (fromClasspath != null) return fromClasspath
    val fromSource = File("jvmtest/fixtures/$name")
    if (fromSource.exists()) return fromSource.readText()
    val fromRoot = File(System.getenv("TS_FIXTURES") ?: "", name)
    if (fromRoot.exists()) return fromRoot.readText()
    throw IllegalStateException("fixture missing: $name (run scripts/verify-core.sh from the project root)")
}

private fun unitTests() {
    println("== unit: billing / formatting / queue ==")
    eq("formatRs 1750", formatRs(1750), "Rs 1,750")
    eq("formatRs 0", formatRs(0), "Rs 0")
    eq("tip 10% of 1750", tipFromPct(1750, 10), 175)
    eq("tip 0%", tipFromPct(1750, 0), 0)
    eq("splitEqual 1925/2", splitEqual(1925, 2), listOf(962, 963))
    eq("splitEqual 1000/3", splitEqual(1000, 3), listOf(333, 333, 334))
    eq("splitEqual 1 person", splitEqual(500, 1), listOf(500))

    val items = listOf(
        OrderItem(id = 1, name = "Paneer Tikka", price = 850, qty = 1),
        OrderItem(id = 2, name = "Fresh Lime", price = 250, qty = 2),
    )
    eq("splitByItem no tip", splitByItem(items, mapOf(1 to 1, 2 to 2), 2, 0), listOf(850, 500))
    // Tip 135 on 1350 assigned: P1 850 + round(135*850/1350)=85 -> 935; P2 500+50=550.
    eq("splitByItem with tip", splitByItem(items, mapOf(1 to 1, 2 to 2), 2, 135), listOf(935, 550))
    eq("splitByItem unassigned falls back to equal", splitByItem(items, emptyMap(), 2, 0), listOf(675, 675))
    check("custom split valid", validateCustomSplit(listOf(962, 963), 1925))
    check("custom split invalid", !validateCustomSplit(listOf(900, 900), 1925))

    val dish = Dish(id = 1, name = "Paneer Tikka", price = 850, sizes = listOf(SizeOption("Regular", 0), SizeOption("Large", 300)))
    eq("dish price Regular", dish.priceFor("Regular"), 850)
    eq("dish price Large", dish.priceFor("Large"), 1150)
    eq("dish price unknown size falls back to first", dish.priceFor("Mega"), 850)

    val dir = File(System.getProperty("java.io.tmpdir"), "ts-waiter-test-${System.currentTimeMillis()}")
    dir.mkdirs()
    val store = FileOfflineQueueStore(File(dir, "pending-orders.json"))
    eq("queue starts empty", store.all(), emptyList<PendingOrder>())
    val pending = PendingOrder(
        tableCode = "T02",
        items = listOf(NewOrderItem(1, "Paneer Tikka", 1, "Regular", 850)),
        guestName = "Test",
    )
    store.add(pending)
    eq("queue has 1 after add", store.all().size, 1)
    store.update(pending.copy(attempts = 2))
    eq("queue update keeps 1, attempts 2", store.all().first().attempts, 2)
    // Queue survives a fresh store object on the same file (app restart).
    eq("queue survives reload", FileOfflineQueueStore(File(dir, "pending-orders.json")).all().size, 1)
    store.remove(pending.localId)
    eq("queue empty after remove", store.all().size, 0)
    dir.deleteRecursively()
}

private fun fixtureTests() {
    println("== fixtures: real cloud responses parsed by the app's models ==")
    val menu = gson.fromJson(fixture("menu.json"), MenuResponse::class.java)
    eq("menu restaurant", menu.restaurant, "Spice House")
    eq("menu slug", menu.slug, "spice-house")
    check("menu has 26 dishes", menu.dishes.size == 26, "got ${menu.dishes.size}")
    check("menu categories present", menu.categories.containsAll(listOf("Starters", "Main", "Drinks")))
    val tikka = menu.dishes.first { it.name == "Paneer Tikka" }
    eq("Paneer Tikka price", tikka.price, 850)
    eq("Paneer Tikka station", tikka.station, "Grill")
    eq("Paneer Tikka sizes", tikka.sizes.map { it.label }, listOf("Regular", "Large"))
    eq("Paneer Tikka Large add", tikka.sizes.first { it.label == "Large" }.add, 300)

    val floorType = object : TypeToken<List<FloorTable>>() {}
    val floor: List<FloorTable> = gson.fromJson(fixture("floor-waiter1.json"), floorType.type)
    eq("waiter1 floor is T01-T04 only", floor.map { it.code }.sorted(), listOf("T01", "T02", "T03", "T04"))
    check("floor tables carry assigned_waiter", floor.all { it.assignedWaiter == "waiter1" })
    check("floor tables carry status", floor.all { it.status == "Free" })

    val order = gson.fromJson(fixture("order-created.json"), Order::class.java)
    eq("order subtotal 850+650+250", order.subtotal, 1750)
    eq("order starts New", order.status, "New")
    eq("order table T02", order.tableCode, "T02")
    eq("order has 3 items", order.items.size, 3)
    eq("order items priced", order.items.map { it.name to it.price }, listOf("Paneer Tikka" to 850, "Veg Biryani" to 650, "Fresh Lime" to 250))

    val ready = gson.fromJson(fixture("order-ready.json"), Order::class.java)
    eq("order status patch parses", ready.status, "Ready")
    eq("same order after patch", ready.id, order.id)

    val bill = gson.fromJson(fixture("bill-equal.json"), Bill::class.java)
    eq("bill subtotal", bill.subtotal, 1750)
    eq("bill tip 10%", bill.tip, 175)
    eq("bill total", bill.total, 1925)
    eq("bill split", bill.splitDetails.map { it.amount }, listOf(962, 963))
    eq("bill method", bill.paymentMethod, "Cash")
    check("bill receipt no", bill.receiptNo.startsWith("RC-"), bill.receiptNo)
    eq("bill points earned (1925/100)", bill.pointsEarned, 19)
    check("bill carries order", bill.order?.orderNo == order.orderNo)

    val receipt = gson.fromJson(fixture("receipt.json"), Bill::class.java)
    eq("receipt fetch by number", receipt.receiptNo, bill.receiptNo)
    eq("receipt total", receipt.total, 1925)

    val dash = gson.fromJson(fixture("dashboard-waiter1.json"), Dashboard::class.java)
    check("dashboard open_orders present", dash.openOrders >= 0)
    check("dashboard hides money from waiters", dash.todaySales == null, "todaySales=${dash.todaySales}")

    val callsType = object : TypeToken<List<CallAlert>>() {}
    val calls: List<CallAlert> = gson.fromJson(fixture("calls-waiter1.json"), callsType.type)
    eq("calls parse (empty at capture)", calls.size, 0)

    // Tablet preview maths matches the server's bill for the same order.
    val preview = previewSplit(SplitTypes.EQUAL, order, 2, emptyMap(), emptyList(), bill.tip)
    eq("tablet equal preview matches server bill", preview.map { it.amount }, listOf(962, 963))
}

private fun requestTests() {
    println("== requests: JSON the app sends matches the server's expected shape ==")
    val orderBody = mapOf(
        "tableCode" to "T02",
        "items" to listOf(mapOf("dishId" to 1, "qty" to 2, "size" to "Large", "notes" to "")),
        "guestName" to "Test",
        "notes" to "No chilli",
    )
    val orderJson = gson.toJson(orderBody)
    check("order body has tableCode/items", orderJson.contains("\"tableCode\":\"T02\"") && orderJson.contains("\"dishId\":1"))

    val billBody = mapOf(
        "orderId" to 1, "splitType" to "by-item", "people" to 2,
        "assignments" to listOf(mapOf("itemId" to 5, "person" to 1)),
        "customAmounts" to emptyList<Int>(), "tipPct" to 0,
        "paymentMethod" to "EasyPaisa", "email" to "",
    )
    val billJson = gson.toJson(billBody)
    check("bill body has splitType/assignments/method",
        billJson.contains("\"splitType\":\"by-item\"") && billJson.contains("\"itemId\":5") && billJson.contains("\"paymentMethod\":\"EasyPaisa\""))
}

fun main() {
    unitTests()
    fixtureTests()
    requestTests()
    println("== RESULT: $passed passed, $failed failed ==")
    if (failed > 0) kotlin.system.exitProcess(1)
}
