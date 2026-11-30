// TableServe Waiter — shared state for the whole waiter flow.
// One ViewModel owns the session + polling: the floor, calls and orders all
// refresh from the same 3-second poll loop (the cloud's own polling rhythm —
// no websockets, same as the web staff UI). The tablet shows a LIVE / OFFLINE
// badge driven by api.health(); when offline, new orders go to the queue.
package com.tableserve.waiter.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.tableserve.waiter.core.ApiException
import com.tableserve.waiter.core.Bill
import com.tableserve.waiter.core.CallAlert
import com.tableserve.waiter.core.Dish
import com.tableserve.waiter.core.FloorTable
import com.tableserve.waiter.core.MenuResponse
import com.tableserve.waiter.core.NewOrderItem
import com.tableserve.waiter.core.OfflineQueueSync
import com.tableserve.waiter.core.Order
import com.tableserve.waiter.core.PendingOrder
import com.tableserve.waiter.core.TableServeApi
import com.tableserve.waiter.core.FileOfflineQueueStore
import com.tableserve.waiter.data.Session
import com.tableserve.waiter.data.SessionStore
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.io.File

data class WaiterUiState(
    val session: Session = Session(),
    val isOnline: Boolean = true,
    val isLoading: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val floor: List<FloorTable> = emptyList(),
    val calls: List<CallAlert> = emptyList(),
    val orders: List<Order> = emptyList(),
    val menu: MenuResponse? = null,
    val openOrders: Int = 0,
    val openCalls: Int = 0,
    val pendingCount: Int = 0,
    val lastBill: Bill? = null,
)

class WaiterViewModel(application: Application) : AndroidViewModel(application) {
    private val sessionStore = SessionStore(application)
    private val queueFile = File(application.filesDir, "pending-orders.json")
    private val queueStore = FileOfflineQueueStore(queueFile)

    private val _state = MutableStateFlow(WaiterUiState(pendingCount = queueStore.all().size))
    val state: StateFlow<WaiterUiState> = _state.asStateFlow()

    private var api: TableServeApi? = null
    private var pollJob: Job? = null

    init {
        viewModelScope.launch {
            val session = sessionStore.session.first()
            _state.value = _state.value.copy(session = session, pendingCount = queueStore.all().size)
            if (session.isLoggedIn) {
                api = TableServeApi(session.baseUrl, session.slug).also { it.token = session.token }
                startPolling()
            }
        }
    }

    private fun update(fn: (WaiterUiState) -> WaiterUiState) {
        _state.value = fn(_state.value)
    }

    fun clearMessage() = update { it.copy(error = null, notice = null) }

    fun setServer(baseUrl: String, slug: String) {
        viewModelScope.launch {
            sessionStore.saveServer(baseUrl.trimEnd('/'), slug.trim().lowercase())
            val session = sessionStore.session.first()
            update { it.copy(session = session) }
        }
    }

    // ---------- login / logout ----------

    fun login(username: String, password: String, onDone: (Boolean) -> Unit = {}) {
        val s = _state.value.session
        viewModelScope.launch {
            update { it.copy(isLoading = true, error = null) }
            try {
                val client = TableServeApi(s.baseUrl, s.slug)
                val res = client.login(username.trim().lowercase(), password)
                api = client
                sessionStore.saveLogin(s.baseUrl, s.slug, res.token, res.user.username, res.user.role, res.user.name)
                val session = sessionStore.session.first()
                update { it.copy(session = session, isLoading = false, notice = "Signed in as ${res.user.name}") }
                startPolling()
                onDone(true)
            } catch (e: Exception) {
                update { it.copy(isLoading = false, error = friendly(e)) }
                onDone(false)
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            pollJob?.cancel()
            api = null
            sessionStore.clear()
            val session = sessionStore.session.first()
            update { WaiterUiState(session = session, pendingCount = queueStore.all().size) }
        }
    }

    // ---------- polling (3s, same as the web staff UI) ----------

    fun startPolling() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (true) {
                refreshAll()
                delay(3000)
            }
        }
    }

    fun refreshAll() {
        val client = api ?: return
        viewModelScope.launch {
            try {
                val online = client.health()
                update { it.copy(isOnline = online) }
                if (!online) return@launch
                val floor = client.floor()
                val calls = client.calls()
                val orders = client.orders()
                val dash = try { client.dashboard() } catch (_: Exception) { null }
                update {
                    it.copy(
                        floor = floor, calls = calls, orders = orders,
                        openOrders = dash?.openOrders ?: orders.count { o -> o.status in listOf("New", "Preparing", "Ready") },
                        openCalls = dash?.openCalls ?: calls.count { c -> c.status == "open" },
                    )
                }
                // Try the offline queue whenever we are back online.
                if (queueStore.all().isNotEmpty()) syncQueue()
            } catch (e: Exception) {
                update { it.copy(isOnline = false, error = null) }
            }
        }
    }

    fun refreshMenu() {
        val client = api ?: return
        viewModelScope.launch {
            try {
                update { it.copy(menu = client.menu()) }
            } catch (e: Exception) {
                update { it.copy(error = friendly(e)) }
            }
        }
    }

    // ---------- calls ----------

    fun setCallStatus(call: CallAlert, status: String) {
        val client = api ?: return
        viewModelScope.launch {
            try {
                client.setCallStatus(call.id, status)
                update { it.copy(notice = "Table ${call.tableCode ?: call.tableId} — call $status") }
                refreshAll()
            } catch (e: Exception) {
                update { it.copy(error = friendly(e)) }
            }
        }
    }

    // ---------- orders ----------

    /** Take an order. Online: straight to the cloud. Offline: into the queue. */
    fun placeOrder(tableCode: String, items: List<NewOrderItem>, guestName: String, notes: String, onDone: (Boolean) -> Unit = {}) {
        val client = api
        viewModelScope.launch {
            update { it.copy(isLoading = true, error = null) }
            if (client == null) {
                update { it.copy(isLoading = false, error = "Sign in first") }
                onDone(false)
                return@launch
            }
            try {
                if (client.health()) {
                    client.createOrder(tableCode, items, guestName, notes)
                    update { it.copy(isLoading = false, notice = "Order sent to kitchen — Table $tableCode") }
                    refreshAll()
                    onDone(true)
                } else {
                    throw ApiException(0, "offline")
                }
            } catch (e: Exception) {
                if (e is ApiException && e.isNetworkError) {
                    queueStore.add(PendingOrder(tableCode = tableCode, items = items, guestName = guestName, notes = notes))
                    update {
                        it.copy(
                            isLoading = false, isOnline = false, pendingCount = queueStore.all().size,
                            notice = "No Wi-Fi — order saved on this tablet, will sync when back online",
                        )
                    }
                    onDone(true)
                } else {
                    update { it.copy(isLoading = false, error = friendly(e)) }
                    onDone(false)
                }
            }
        }
    }

    fun setOrderStatus(order: Order, status: String) {
        val client = api ?: return
        viewModelScope.launch {
            try {
                client.setOrderStatus(order.id, status)
                update { it.copy(notice = "${order.orderNo} → $status") }
                refreshAll()
            } catch (e: Exception) {
                update { it.copy(error = friendly(e)) }
            }
        }
    }

    fun syncQueue() {
        val client = api ?: return
        viewModelScope.launch {
            val result = OfflineQueueSync(client, queueStore).syncAll()
            update { it.copy(pendingCount = queueStore.all().size) }
            if (result.synced > 0) {
                update { it.copy(notice = "Synced ${result.synced} queued order(s) to the kitchen") }
                refreshAll()
            }
        }
    }

    fun queuedOrders(): List<PendingOrder> = queueStore.all()

    fun dropQueuedOrder(localId: String) {
        queueStore.remove(localId)
        update { it.copy(pendingCount = queueStore.all().size, notice = "Queued order removed") }
    }

    // ---------- billing ----------

    fun payBill(
        order: Order,
        splitType: String,
        people: Int,
        assignments: List<Map<String, Int>>,
        customAmounts: List<Int>,
        tipPct: Int,
        tipAmount: Int?,
        paymentMethod: String,
        email: String,
        onDone: (Bill?) -> Unit = {},
    ) {
        val client = api ?: return
        viewModelScope.launch {
            update { it.copy(isLoading = true, error = null) }
            try {
                val bill = client.createBill(
                    orderId = order.id, splitType = splitType, people = people,
                    assignments = assignments, customAmounts = customAmounts,
                    tipPct = tipPct, tipAmount = tipAmount,
                    paymentMethod = paymentMethod, email = email,
                )
                update { it.copy(isLoading = false, lastBill = bill, notice = "Paid — receipt ${bill.receiptNo}") }
                refreshAll()
                onDone(bill)
            } catch (e: Exception) {
                update { it.copy(isLoading = false, error = friendly(e)) }
                onDone(null)
            }
        }
    }

    fun clearBill() = update { it.copy(lastBill = null) }

    private fun friendly(e: Exception): String = when (e) {
        is ApiException -> when {
            e.isNetworkError -> "No connection to the cloud — check Wi-Fi. Orders will queue offline."
            e.status == 401 -> "Session expired — sign in again."
            e.status == 403 -> e.message ?: "Not allowed for your role."
            else -> e.message ?: "Request failed."
        }
        else -> e.message ?: "Something went wrong."
    }
}

/** Menu dish currently being picked, with chosen size + qty, for the order screen. */
data class CartLine(
    val dish: Dish,
    val size: String,
    val qty: Int,
    val notes: String = "",
) {
    val unitPrice: Int get() = dish.priceFor(size)
    val lineTotal: Int get() = unitPrice * qty
    fun toNewOrderItem() = NewOrderItem(dish.id, dish.name, qty, size, unitPrice, notes)
}
