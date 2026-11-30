// TableServe Waiter — pure-Kotlin models (no Android imports).
// Field names mirror the cloud API JSON exactly (server/index.js + db.js).
// Gson maps them with @SerializedName so Kotlin stays camelCase.
package com.tableserve.waiter.core

import com.google.gson.annotations.SerializedName

data class SizeOption(
    @SerializedName("label") val label: String = "",
    @SerializedName("add") val add: Int = 0,
)

data class Dish(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("name") val name: String = "",
    @SerializedName("description") val description: String = "",
    @SerializedName("price") val price: Int = 0,
    @SerializedName("category") val category: String = "",
    @SerializedName("spice") val spice: String = "Mild",
    @SerializedName("veg") val veg: Boolean = true,
    @SerializedName("station") val station: String = "Fry",
    @SerializedName("sizes") val sizes: List<SizeOption> = emptyList(),
    @SerializedName("emoji") val emoji: String = "🍽️",
    @SerializedName("deal") val deal: String = "",
    @SerializedName("available") val available: Boolean = true,
) {
    /** Price for a chosen size label (server: price + size.add, first size if unknown). */
    fun priceFor(sizeLabel: String?): Int {
        val size = sizes.firstOrNull { it.label == sizeLabel } ?: sizes.firstOrNull()
        return price + (size?.add ?: 0)
    }
}

data class MenuResponse(
    @SerializedName("restaurant") val restaurant: String = "",
    @SerializedName("slug") val slug: String = "",
    @SerializedName("categories") val categories: List<String> = emptyList(),
    @SerializedName("dishes") val dishes: List<Dish> = emptyList(),
)

data class OrderItem(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("order_id") val orderId: Int = 0,
    @SerializedName("dish_id") val dishId: Int? = null,
    @SerializedName("name") val name: String = "",
    @SerializedName("price") val price: Int = 0,
    @SerializedName("qty") val qty: Int = 1,
    @SerializedName("size") val size: String = "",
    @SerializedName("station") val station: String = "Fry",
    @SerializedName("status") val status: String = "New",
    @SerializedName("notes") val notes: String = "",
) {
    val lineTotal: Int get() = price * qty
}

data class Order(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("order_no") val orderNo: String = "",
    @SerializedName("table_id") val tableId: Int = 0,
    @SerializedName("table_code") val tableCode: String? = null,
    @SerializedName("table_name") val tableName: String? = null,
    @SerializedName("guest_name") val guestName: String = "",
    @SerializedName("status") val status: String = "New",
    @SerializedName("notes") val notes: String = "",
    @SerializedName("subtotal") val subtotal: Int = 0,
    @SerializedName("created_at") val createdAt: String = "",
    @SerializedName("updated_at") val updatedAt: String = "",
    @SerializedName("items") val items: List<OrderItem> = emptyList(),
)

data class CallAlert(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("table_id") val tableId: Int = 0,
    @SerializedName("status") val status: String = "open",
    @SerializedName("created_at") val createdAt: String = "",
    @SerializedName("resolved_at") val resolvedAt: String? = null,
    @SerializedName("table_code") val tableCode: String? = null,
    @SerializedName("table_name") val tableName: String? = null,
)

/** One floor-map cell. `status` is server-computed: Free / Ordered / Food Ready /
 *  Bill Requested / Needs Help. `order` is the table's latest open order (if any),
 *  `openCall` the open/acknowledged call-waiter request (if any). */
data class FloorTable(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("code") val code: String = "",
    @SerializedName("name") val name: String = "",
    @SerializedName("seats") val seats: Int = 4,
    @SerializedName("pos_x") val posX: Int = 0,
    @SerializedName("pos_y") val posY: Int = 0,
    @SerializedName("active") val active: Int = 1,
    @SerializedName("assigned_waiter") val assignedWaiter: String = "",
    @SerializedName("status") val status: String = "Free",
    @SerializedName("openCall") val openCall: CallAlert? = null,
    @SerializedName("order") val order: Order? = null,
)

data class SplitDetail(
    @SerializedName("person") val person: Int = 1,
    @SerializedName("amount") val amount: Int = 0,
)

data class Bill(
    @SerializedName("id") val id: Int = 0,
    @SerializedName("order_id") val orderId: Int = 0,
    @SerializedName("receipt_no") val receiptNo: String = "",
    @SerializedName("split_type") val splitType: String = "equal",
    @SerializedName("people") val people: Int = 1,
    @SerializedName("split_details") val splitDetails: List<SplitDetail> = emptyList(),
    @SerializedName("subtotal") val subtotal: Int = 0,
    @SerializedName("tip") val tip: Int = 0,
    @SerializedName("total") val total: Int = 0,
    @SerializedName("payment_method") val paymentMethod: String = "",
    @SerializedName("email") val email: String = "",
    @SerializedName("created_at") val createdAt: String = "",
    @SerializedName("order") val order: Order? = null,
    @SerializedName("points_earned") val pointsEarned: Int = 0,
    @SerializedName("email_sent") val emailSent: Boolean = false,
    @SerializedName("email_error") val emailError: String? = null,
)

data class UserInfo(
    @SerializedName("username") val username: String = "",
    @SerializedName("role") val role: String = "",
    @SerializedName("name") val name: String = "",
    @SerializedName("slug") val slug: String = "",
)

data class LoginResponse(
    @SerializedName("token") val token: String = "",
    @SerializedName("user") val user: UserInfo = UserInfo(),
)

data class Dashboard(
    @SerializedName("open_orders") val openOrders: Int = 0,
    @SerializedName("open_calls") val openCalls: Int = 0,
    // Owner/manager/cashier only — waiters get workload, not money (server rule).
    @SerializedName("today_sales") val todaySales: Int? = null,
    @SerializedName("avg_stars") val avgStars: Double? = null,
    @SerializedName("total_points") val totalPoints: Int? = null,
)

/** One line of a new order, as the waiter builds it on the tablet. */
data class NewOrderItem(
    val dishId: Int,
    val dishName: String,
    val qty: Int,
    val size: String,
    val unitPrice: Int,
    val notes: String = "",
) {
    val lineTotal: Int get() = unitPrice * qty
}

object OrderStatuses {
    const val NEW = "New"
    const val PREPARING = "Preparing"
    const val READY = "Ready"
    const val SERVED = "Served"
    const val PAID = "Paid"
    const val CANCELLED = "Cancelled"
    val ALL = listOf(NEW, PREPARING, READY, SERVED, PAID, CANCELLED)
    /** Statuses a waiter may set from the tablet (server accepts these for waiters). */
    val WAITER_SETTABLE = listOf(READY, SERVED)
}

object PaymentMethods {
    // Must match the server's METHODS list exactly (POST /bills rejects anything else).
    val ALL = listOf("Cash", "Bank Transfer", "Card", "Google Pay", "EasyPaisa", "JazzCash")
}

object SplitTypes {
    const val EQUAL = "equal"
    const val BY_ITEM = "by-item"
    const val CUSTOM = "custom"
}
