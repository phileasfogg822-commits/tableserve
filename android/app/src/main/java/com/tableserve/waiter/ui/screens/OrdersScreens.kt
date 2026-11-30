// TableServe Waiter — live orders for my tables (3s polling) + call-waiter list.
package com.tableserve.waiter.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavController
import com.tableserve.waiter.core.formatRs
import com.tableserve.waiter.ui.BigButton
import com.tableserve.waiter.ui.BigOutlineButton
import com.tableserve.waiter.ui.MessageBanner
import com.tableserve.waiter.ui.Routes
import com.tableserve.waiter.ui.TopBar
import com.tableserve.waiter.ui.WaiterViewModel
import com.tableserve.waiter.ui.statusColor
import com.tableserve.waiter.ui.theme.TableServeNavy

@Composable
fun OrdersScreen(vm: WaiterViewModel, nav: NavController) {
    val state by vm.state.collectAsState()
    Column(Modifier.fillMaxSize()) {
        TopBar("My orders", state, nav)
        MessageBanner(state, vm)
        val open = state.orders.filter { it.status != "Paid" && it.status != "Cancelled" }
        val done = state.orders.filter { it.status == "Paid" || it.status == "Cancelled" }
        LazyColumn(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Text("Open (${open.size})", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy) }
            items(open) { order ->
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${order.orderNo} • Table ${order.tableCode}", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                            Text(order.status, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = statusColor(order.status))
                        }
                        Text("${order.items.sumOf { it.qty }} item(s) • Subtotal ${formatRs(order.subtotal)}", fontSize = 17.sp)
                        Text(order.items.joinToString(", ") { "${it.qty}× ${it.name}" }, fontSize = 16.sp, color = TableServeNavy)
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            BigOutlineButton("Table", onClick = { order.tableCode?.let { nav.navigate(Routes.table(it)) } })
                            if (order.status == "Ready") {
                                BigButton("✓ Served", onClick = { vm.setOrderStatus(order, "Served") })
                            }
                            if (order.status != "Paid") {
                                BigButton("🧾 Bill", onClick = { nav.navigate(Routes.bill(order.id)) })
                            }
                        }
                    }
                }
            }
            item { Text("Paid / closed (${done.size})", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy) }
            items(done) { order ->
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFF1F5F9)), modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${order.orderNo} • Table ${order.tableCode}", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Text("${order.status} • ${formatRs(order.subtotal)}", fontSize = 17.sp)
                    }
                }
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}

@Composable
fun CallsScreen(vm: WaiterViewModel, nav: NavController) {
    val state by vm.state.collectAsState()
    Column(Modifier.fillMaxSize()) {
        TopBar("🔔 Call waiter", state, nav)
        MessageBanner(state, vm)
        if (state.calls.isEmpty()) {
            Text("No one is calling a waiter right now.", fontSize = 19.sp, color = TableServeNavy, modifier = Modifier.padding(24.dp))
        }
        LazyColumn(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(state.calls) { call ->
                Card(
                    colors = CardDefaults.cardColors(
                        containerColor = if (call.status == "open") Color(0xFFFEE2E2) else Color.White,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(18.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Table ${call.tableCode ?: call.tableId}", fontSize = 24.sp, fontWeight = FontWeight.Bold)
                            Text(call.status.uppercase(), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = statusColor("Needs Help"))
                        }
                        Text("Called at ${call.createdAt}", fontSize = 16.sp, color = TableServeNavy)
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (call.status == "open") {
                                BigButton("✓ I'm on my way", onClick = { vm.setCallStatus(call, "acknowledged") }, modifier = Modifier.weight(1f))
                            }
                            BigOutlineButton("✓ Resolved", onClick = { vm.setCallStatus(call, "resolved") }, modifier = Modifier.weight(1f))
                            BigOutlineButton("Open table", onClick = { call.tableCode?.let { nav.navigate(Routes.table(it)) } })
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}
