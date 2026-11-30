// TableServe Waiter — HTTP layer (pure Kotlin + OkHttp + Gson, no Android imports).
// Every path mirrors server/index.js exactly. All calls are scoped by restaurant
// slug: /api/r/:slug/...  The JWT is per-restaurant; the server rejects a token
// replayed at another slug with 403.
package com.tableserve.waiter.core

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, message: String) : Exception(message) {
    /** True when the failure is the network itself (no HTTP response at all). */
    val isNetworkError: Boolean get() = status == 0
}

class TableServeApi(
    baseUrl: String,
    val slug: String,
) {
    val baseUrl: String = baseUrl.trimEnd('/')
    var token: String? = null

    private val gson = Gson()
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun url(path: String) = "$baseUrl/api/r/$slug$path"

    private fun request(path: String, method: String = "GET", bodyJson: String? = null, auth: Boolean = true): String {
        val builder = Request.Builder().url(url(path))
        if (auth) {
            val t = token ?: throw ApiException(401, "Login required — no session token")
            builder.header("Authorization", "Bearer $t")
        }
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post((bodyJson ?: "{}").toRequestBody(jsonMediaType))
            "PATCH" -> builder.patch((bodyJson ?: "{}").toRequestBody(jsonMediaType))
            else -> throw IllegalArgumentException("Unsupported method $method")
        }
        val response = try {
            client.newCall(builder.build()).execute()
        } catch (e: Exception) {
            throw ApiException(0, "No connection to $baseUrl (${e.message ?: "network error"})")
        }
        val body = response.body?.string().orEmpty()
        response.close()
        if (!response.isSuccessful) {
            val err = try {
                gson.fromJson(body, Map::class.java)["error"]?.toString()
            } catch (_: Exception) {
                null
            } ?: "Request failed (${response.code})"
            throw ApiException(response.code, err)
        }
        return body
    }

    private inline fun <reified T> get(path: String, auth: Boolean = true): T =
        gson.fromJson(request(path, "GET", null, auth), T::class.java)

    private inline fun <reified T> post(path: String, body: Any, auth: Boolean = true): T =
        gson.fromJson(request(path, "POST", gson.toJson(body), auth), T::class.java)

    private inline fun <reified T> patch(path: String, body: Any, auth: Boolean = true): T =
        gson.fromJson(request(path, "PATCH", gson.toJson(body), auth), T::class.java)

    private fun <T> listOf(json: String, type: TypeToken<T>): T = gson.fromJson(json, type.type)

    // ---------- connectivity ----------
    /** GET /api/health — no slug, no auth. True when the cloud answers. */
    fun health(): Boolean = try {
        val req = Request.Builder().url("$baseUrl/api/health").get().build()
        client.newCall(req).execute().use { it.isSuccessful }
    } catch (_: Exception) {
        false
    }

    // ---------- auth ----------
    /** POST /api/r/:slug/auth/login {username, password} -> {token, user}. */
    fun login(username: String, password: String): LoginResponse {
        val res = post<LoginResponse>("/auth/login", mapOf("username" to username, "password" to password), auth = false)
        token = res.token
        return res
    }

    // ---------- menu ----------
    /** GET /api/r/:slug/menu — public, no auth needed. */
    fun menu(): MenuResponse = get("/menu", auth = false)

    // ---------- floor / orders (waiter-scoped server-side) ----------
    /** GET /api/r/:slug/floor — waiters see only their own tables. */
    fun floor(): List<FloorTable> =
        listOf(request("/floor"), object : TypeToken<List<FloorTable>>() {})

    /** GET /api/r/:slug/orders — waiters see only their own tables' orders. */
    fun orders(): List<Order> =
        listOf(request("/orders"), object : TypeToken<List<Order>>() {})

    /** GET /api/r/:slug/table/:code/orders — latest 10 orders for one table. */
    fun tableOrders(tableCode: String): List<Order> =
        listOf(request("/table/$tableCode/orders"), object : TypeToken<List<Order>>() {})

    /** POST /api/r/:slug/orders — waiter takes an order (same endpoint guests use). */
    fun createOrder(tableCode: String, items: List<NewOrderItem>, guestName: String = "", notes: String = ""): Order {
        val body = mapOf(
            "tableCode" to tableCode,
            "items" to items.map { mapOf("dishId" to it.dishId, "qty" to it.qty, "size" to it.size, "notes" to it.notes) },
            "guestName" to guestName,
            "notes" to notes,
        )
        return post("/orders", body)
    }

    /** PATCH /api/r/:slug/orders/:id/status — waiter may set Ready/Served on own tables. */
    fun setOrderStatus(orderId: Int, status: String): Order =
        patch("/orders/$orderId/status", mapOf("status" to status))

    // ---------- call waiter ----------
    /** GET /api/r/:slug/calls — open + acknowledged, waiter-scoped server-side. */
    fun calls(): List<CallAlert> =
        listOf(request("/calls"), object : TypeToken<List<CallAlert>>() {})

    /** PATCH /api/r/:slug/calls/:id {status: acknowledged|resolved}. */
    fun setCallStatus(callId: Int, status: String) {
        request("/calls/$callId", "PATCH", gson.toJson(mapOf("status" to status)))
    }

    // ---------- billing / receipt ----------
    /**
     * POST /api/r/:slug/bills — records payment only, no gateway, no card capture.
     * splitType: equal | by-item | custom. For by-item, assignments are
     * [{itemId, person}]; for custom, customAmounts must add up to subtotal+tip.
     * tipPct and tipAmount are alternatives (tipAmount wins when given).
     */
    fun createBill(
        orderId: Int,
        splitType: String,
        people: Int,
        assignments: List<Map<String, Int>> = emptyList(),
        customAmounts: List<Int> = emptyList(),
        tipPct: Int = 0,
        tipAmount: Int? = null,
        paymentMethod: String,
        email: String = "",
    ): Bill {
        val body = mutableMapOf<String, Any>(
            "orderId" to orderId,
            "splitType" to splitType,
            "people" to people,
            "assignments" to assignments,
            "customAmounts" to customAmounts,
            "tipPct" to tipPct,
            "paymentMethod" to paymentMethod,
            "email" to email,
        )
        if (tipAmount != null) body["tipAmount"] = tipAmount
        return post("/bills", body)
    }

    /** GET /api/r/:slug/receipt/:id — by bill id or receipt number. */
    fun receipt(idOrNo: String): Bill = get("/receipt/$idOrNo")

    // ---------- dashboard (waiters: open_orders + open_calls only, no money) ----------
    fun dashboard(): Dashboard = get("/admin/dashboard")
}
