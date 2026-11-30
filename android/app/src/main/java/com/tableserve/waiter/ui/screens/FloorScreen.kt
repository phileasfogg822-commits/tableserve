// TableServe Waiter — floor map: MY tables only (server-enforced scoping).
// Big table cards with status colour, seats, open-call badge and the live order.
// Tap a table to open it. Call-waiter alerts surface here and on the Calls tab.
package com.tableserve.waiter.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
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
import com.tableserve.waiter.core.FloorTable
import com.tableserve.waiter.ui.BigButton
import com.tableserve.waiter.ui.BigOutlineButton
import com.tableserve.waiter.ui.LiveBadge
import com.tableserve.waiter.ui.MessageBanner
import com.tableserve.waiter.ui.Routes
import com.tableserve.waiter.ui.WaiterViewModel
import com.tableserve.waiter.ui.statusColor
import com.tableserve.waiter.ui.theme.TableServeNavy
import com.tableserve.waiter.ui.theme.TableServeOrange

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FloorScreen(vm: WaiterViewModel, nav: NavController) {
    val state by vm.state.collectAsState()
    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Text("🍽️ My Floor", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
                Text(
                    "${state.session.name} • ${state.session.slug} • ${state.openOrders} open orders • ${state.openCalls} open calls",
                    fontSize = 16.sp, color = TableServeNavy,
                )
            }
            LiveBadge(state.isOnline, state.pendingCount)
        }
        MessageBanner(state, vm)
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BigButton("🔔 Calls (${state.calls.size})", onClick = { nav.navigate(Routes.CALLS) }, modifier = Modifier.weight(1f))
            BigButton("📋 Orders", onClick = { nav.navigate(Routes.ORDERS) }, modifier = Modifier.weight(1f))
            BigOutlineButton("↻ Refresh", onClick = { vm.refreshAll() })
            BigOutlineButton("⚙️", onClick = { nav.navigate(Routes.SETTINGS) })
        }
        if (state.calls.any { it.status == "open" }) {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
                modifier = Modifier.fillMaxWidth().padding(16.dp),
                onClick = { nav.navigate(Routes.CALLS) },
            ) {
                Text(
                    "🔔 ${state.calls.count { it.status == "open" }} table(s) calling a waiter — tap to answer",
                    fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Color(0xFFB91C1C),
                    modifier = Modifier.padding(16.dp),
                )
            }
        }
        if (state.floor.isEmpty()) {
            Text(
                "No tables assigned to you yet — or the floor is still loading.\n" +
                    "A waiter with no assignment sees all tables (small-restaurant fallback).",
                fontSize = 18.sp, color = TableServeNavy, modifier = Modifier.padding(24.dp),
            )
        }
        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = 300.dp),
            modifier = Modifier.fillMaxSize().padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            items(state.floor) { table -> FloorTableCard(table) { nav.navigate(Routes.table(table.code)) } }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FloorTableCard(table: FloorTable, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth().height(190.dp),
    ) {
        Column(Modifier.padding(18.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(table.name, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
                Text(table.code, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
            }
            Spacer(Modifier.height(6.dp))
            Text("🪑 ${table.seats} seats", fontSize = 17.sp, color = TableServeNavy)
            Spacer(Modifier.height(10.dp))
            Text(
                "● ${table.status}",
                fontSize = 20.sp, fontWeight = FontWeight.Bold, color = statusColor(table.status),
            )
            if (table.openCall != null) {
                Text("🔔 Call waiter — waiting", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Color(0xFFB91C1C))
            }
            table.order?.let { order ->
                Text(
                    "${order.orderNo} • ${order.status} • ${order.items.sumOf { it.qty }} item(s)",
                    fontSize = 16.sp, color = TableServeNavy,
                )
            }
        }
    }
}
