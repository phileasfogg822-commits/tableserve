// TableServe Waiter — one table: its live order, call-waiter status and actions.
// From here the waiter takes a new order, marks food Served, or opens the bill.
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
fun TableScreen(vm: WaiterViewModel, nav: NavController, code: String) {
    val state by vm.state.collectAsState()
    val table = state.floor.firstOrNull { it.code == code }
    val order = table?.order
    Column(Modifier.fillMaxSize()) {
        TopBar(table?.name ?: "Table $code", state, nav)
        MessageBanner(state, vm)
        if (table == null) {
            Text("Table $code is not on your floor (or the floor is still loading).", fontSize = 18.sp, modifier = Modifier.padding(24.dp))
            return@Column
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BigButton("＋ Take order", onClick = { nav.navigate(Routes.takeOrder(code)) }, modifier = Modifier.weight(1f))
            if (order != null && order.status != "Paid") {
                BigButton("🧾 Bill", onClick = { nav.navigate(Routes.bill(order.id)) }, modifier = Modifier.weight(1f))
            }
            BigOutlineButton("↻", onClick = { vm.refreshAll() })
        }
        Spacer(Modifier.height(12.dp))
        Card(
            colors = CardDefaults.cardColors(containerColor = Color.White),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        ) {
            Column(Modifier.padding(18.dp)) {
                Text("Status: ${table.status}", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = statusColor(table.status))
                Text("🪑 ${table.seats} seats", fontSize = 17.sp, color = TableServeNavy)
                table.openCall?.let {
                    Text("🔔 Call waiter: ${it.status} — tap Calls to answer it.", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Color(0xFFB91C1C))
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        if (order == null) {
            Text("No open order on this table yet.", fontSize = 18.sp, color = TableServeNavy, modifier = Modifier.padding(16.dp))
        } else {
            Text(
                "${order.orderNo} • ${order.status} • Subtotal ${formatRs(order.subtotal)}",
                fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            if (order.guestName.isNotBlank()) Text("Guest: ${order.guestName}", fontSize = 17.sp, modifier = Modifier.padding(horizontal = 16.dp))
            if (order.notes.isNotBlank()) Text("Notes: ${order.notes}", fontSize = 17.sp, modifier = Modifier.padding(horizontal = 16.dp))
            LazyColumn(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(order.items) { item ->
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
                        Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(Modifier.weight(1f)) {
                                Text("${item.qty} × ${item.name}${if (item.size.isNotBlank()) " (${item.size})" else ""}", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                                Text("${item.station} • ${item.status}${if (item.notes.isNotBlank()) " • ${item.notes}" else ""}", fontSize = 15.sp, color = TableServeNavy)
                            }
                            Text(formatRs(item.lineTotal), fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (order.status == "Ready") {
                    BigButton("✓ Mark Served", onClick = { vm.setOrderStatus(order, "Served") }, modifier = Modifier.weight(1f))
                }
                if (order.status == "New" || order.status == "Preparing") {
                    Text("Kitchen is still working on this order — it will show Ready here.", fontSize = 16.sp, color = TableServeNavy, modifier = Modifier.weight(1f))
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}
