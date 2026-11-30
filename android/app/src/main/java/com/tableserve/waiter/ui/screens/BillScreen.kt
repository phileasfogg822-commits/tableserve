// TableServe Waiter — bill + split + pay + e-receipt for one order.
// Split: Equal / By item (assign each dish line to a person) / Custom amounts.
// Tip: 0/5/10/15% or a custom amount. Payment is RECORDED only — no gateway,
// no card capture (same as the cloud). E-receipt shows on screen after payment.
package com.tableserve.waiter.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavController
import com.tableserve.waiter.core.Bill
import com.tableserve.waiter.core.PaymentMethods
import com.tableserve.waiter.core.SplitTypes
import com.tableserve.waiter.core.formatRs
import com.tableserve.waiter.core.previewSplit
import com.tableserve.waiter.core.splitEqual
import com.tableserve.waiter.core.tipFromPct
import com.tableserve.waiter.core.validateCustomSplit
import com.tableserve.waiter.ui.BigButton
import com.tableserve.waiter.ui.BigOutlineButton
import com.tableserve.waiter.ui.MessageBanner
import com.tableserve.waiter.ui.TopBar
import com.tableserve.waiter.ui.WaiterViewModel
import com.tableserve.waiter.ui.theme.TableServeNavy
import com.tableserve.waiter.ui.theme.TableServeOrange
import com.tableserve.waiter.ui.theme.TableServeSuccess

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BillScreen(vm: WaiterViewModel, nav: NavController, orderId: Int) {
    val state by vm.state.collectAsState()
    val order = state.orders.firstOrNull { it.id == orderId }
        ?: state.floor.mapNotNull { it.order }.firstOrNull { it.id == orderId }
    val bill = state.lastBill

    var splitType by remember { mutableStateOf(SplitTypes.EQUAL) }
    var people by remember { mutableStateOf(2) }
    var tipPct by remember { mutableStateOf(10) }
    var customTip by remember { mutableStateOf("") }
    var method by remember { mutableStateOf("Cash") }
    var email by remember { mutableStateOf("") }
    var assignments by remember { mutableStateOf<Map<Int, Int>>(emptyMap()) }
    var customAmounts by remember { mutableStateOf<List<String>>(emptyList()) }

    Column(Modifier.fillMaxSize()) {
        TopBar("🧾 Bill", state, nav)
        MessageBanner(state, vm)
        if (bill != null && bill.orderId == orderId) {
            ReceiptView(bill, onDone = { vm.clearBill(); nav.popBackStack() })
            return@Column
        }
        if (order == null) {
            Text("Order not found — it may already be paid. Pull the floor to refresh.", fontSize = 18.sp, modifier = Modifier.padding(24.dp))
            return@Column
        }
        val tip = customTip.toIntOrNull() ?: tipFromPct(order.subtotal, tipPct)
        val total = order.subtotal + tip
        val customInts = customAmounts.map { it.toIntOrNull() ?: 0 }
        val preview = previewSplit(splitType, order, people, assignments, customInts, tip)
        val customOk = splitType != SplitTypes.CUSTOM || validateCustomSplit(customInts, total)

        LazyColumn(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Text("${order.orderNo} • Table ${order.tableCode}", fontSize = 22.sp, fontWeight = FontWeight.Bold)
                        for (item in order.items) {
                            Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("${item.qty} × ${item.name}${if (item.size.isNotBlank()) " (${item.size})" else ""}", fontSize = 17.sp, modifier = Modifier.weight(1f))
                                Text(formatRs(item.lineTotal), fontSize = 17.sp)
                            }
                        }
                        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Subtotal", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            Text(formatRs(order.subtotal), fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            item {
                Text("Split the bill", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    BigOutlineButton("Equal", onClick = { splitType = SplitTypes.EQUAL })
                    BigOutlineButton("By item", onClick = { splitType = SplitTypes.BY_ITEM })
                    BigOutlineButton("Custom", onClick = {
                        splitType = SplitTypes.CUSTOM
                        if (customAmounts.size != people) customAmounts = splitEqual(total, people).map { it.toString() }
                    })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    Text("People:", fontSize = 18.sp, modifier = Modifier.padding(top = 14.dp))
                    BigOutlineButton("−", onClick = { if (people > 1) people-- })
                    Text("$people", fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 12.dp))
                    BigOutlineButton("+", onClick = { if (people < 12) people++ })
                }
            }
            if (splitType == SplitTypes.BY_ITEM) {
                item {
                    Text("Tap a dish line, then tap who pays for it:", fontSize = 17.sp, color = TableServeNavy)
                    for (item in order.items) {
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${item.qty} × ${item.name} — ${formatRs(item.lineTotal)}", fontSize = 17.sp, modifier = Modifier.weight(1f))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                for (p in 1..people) {
                                    val selected = assignments[item.id] == p
                                    if (selected) BigButton("P$p", onClick = { assignments = assignments - item.id }) else BigOutlineButton("P$p", onClick = { assignments = assignments + (item.id to p) })
                                }
                            }
                        }
                    }
                }
            }
            if (splitType == SplitTypes.CUSTOM) {
                item {
                    Text("Custom amounts must add up to ${formatRs(total)}.", fontSize = 17.sp, color = TableServeNavy)
                    for (p in 1..people) {
                        OutlinedTextField(
                            value = customAmounts.getOrNull(p - 1) ?: "",
                            onValueChange = { v ->
                                val list = customAmounts.toMutableList()
                                while (list.size < people) list.add("0")
                                list[p - 1] = v.filter { it.isDigit() }
                                customAmounts = list
                            },
                            label = { Text("Person $p (Rs)") }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (!customOk) Text("⚠ Custom amounts add up to ${formatRs(customInts.sum())}, not ${formatRs(total)}.", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Color(0xFFB91C1C))
                }
            }
            item {
                Text("Tip", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (pct in listOf(0, 5, 10, 15)) {
                        if (tipPct == pct && customTip.isBlank()) BigButton("$pct%", onClick = {}) else BigOutlineButton("$pct%", onClick = { tipPct = pct; customTip = "" })
                    }
                }
                OutlinedTextField(
                    value = customTip, onValueChange = { customTip = it.filter { c -> c.isDigit() } },
                    label = { Text("Or custom tip (Rs)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Tip", fontSize = 18.sp)
                    Text(formatRs(tip), fontSize = 18.sp, fontWeight = FontWeight.Bold)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Total", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text(formatRs(total), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
                }
                Text("Split preview:", fontSize = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                for (s in preview) Text("Person ${s.person}: ${formatRs(s.amount)}", fontSize = 17.sp)
            }
            item {
                Text("Payment method (recorded only — no gateway)", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
                androidx.compose.foundation.layout.FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (m in PaymentMethods.ALL) {
                        if (method == m) BigButton(m, onClick = {}) else BigOutlineButton(m, onClick = { method = m })
                    }
                }
                OutlinedTextField(
                    value = email, onValueChange = { email = it },
                    label = { Text("E-receipt email (optional)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
                Spacer(Modifier.height(12.dp))
                BigButton(
                    "Record payment — ${formatRs(total)} ($method)",
                    onClick = {
                        vm.payBill(
                            order = order, splitType = splitType, people = people,
                            assignments = assignments.map { mapOf("itemId" to it.key, "person" to it.value) },
                            customAmounts = if (splitType == SplitTypes.CUSTOM) customInts else emptyList(),
                            tipPct = tipPct, tipAmount = customTip.toIntOrNull(),
                            paymentMethod = method, email = email,
                        )
                    },
                    enabled = customOk && !state.isLoading,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

@Composable
private fun ReceiptView(bill: Bill, onDone: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp)) {
                Text("✅ Payment recorded", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = TableServeSuccess)
                Spacer(Modifier.height(8.dp))
                Text("Receipt ${bill.receiptNo}", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text("Order ${bill.order?.orderNo ?: ""} • Table ${bill.order?.tableCode ?: ""}", fontSize = 18.sp)
                Text(bill.createdAt, fontSize = 16.sp, color = TableServeNavy)
                Spacer(Modifier.height(12.dp))
                bill.order?.items?.forEach { item ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${item.qty} × ${item.name}", fontSize = 17.sp, modifier = Modifier.weight(1f))
                        Text(formatRs(item.lineTotal), fontSize = 17.sp)
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Subtotal", fontSize = 18.sp); Text(formatRs(bill.subtotal), fontSize = 18.sp)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Tip", fontSize = 18.sp); Text(formatRs(bill.tip), fontSize = 18.sp)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Total", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text(formatRs(bill.total), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
                }
                Text("Payment: ${bill.paymentMethod}", fontSize = 18.sp, modifier = Modifier.padding(top = 8.dp))
                Text("Split: ${bill.splitType} (${bill.people} ${if (bill.people == 1) "person" else "people"})", fontSize = 18.sp)
                bill.splitDetails.forEach { Text("Person ${it.person}: ${formatRs(it.amount)}", fontSize = 17.sp) }
                if (bill.pointsEarned > 0) Text("🎁 ${bill.pointsEarned} reward point(s) earned for this table", fontSize = 17.sp, modifier = Modifier.padding(top = 8.dp))
                if (bill.emailSent) Text("📧 E-receipt emailed", fontSize = 17.sp)
                bill.emailError?.let { Text("Note: $it", fontSize = 16.sp, color = TableServeNavy) }
            }
        }
        Spacer(Modifier.height(16.dp))
        BigButton("Done — back to floor", onClick = onDone, modifier = Modifier.fillMaxWidth())
    }
}
