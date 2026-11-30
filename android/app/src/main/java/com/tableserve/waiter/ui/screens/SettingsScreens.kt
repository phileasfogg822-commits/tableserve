// TableServe Waiter — offline queue + settings (server URL, sign out).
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
import com.tableserve.waiter.ui.theme.TableServeNavy

@Composable
fun QueueScreen(vm: WaiterViewModel, nav: NavController) {
    val state by vm.state.collectAsState()
    val queued = vm.queuedOrders()
    Column(Modifier.fillMaxSize()) {
        TopBar("📶 Offline queue", state, nav)
        MessageBanner(state, vm)
        Text(
            "Orders taken without Wi-Fi wait here and sync oldest-first when the cloud answers. " +
                "Nothing is dropped silently — a failed sync stays queued and retries.",
            fontSize = 17.sp, color = TableServeNavy, modifier = Modifier.padding(16.dp),
        )
        BigButton("↻ Sync now", onClick = { vm.syncQueue() }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp))
        Spacer(Modifier.height(12.dp))
        if (queued.isEmpty()) {
            Text("Queue is empty — nothing waiting to sync.", fontSize = 18.sp, modifier = Modifier.padding(16.dp))
        }
        LazyColumn(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(queued) { pending ->
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Table ${pending.tableCode}", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                            Text(formatRs(pending.subtotal), fontSize = 19.sp, fontWeight = FontWeight.Bold)
                        }
                        Text(pending.items.joinToString(", ") { "${it.qty}× ${it.dishName}" }, fontSize = 16.sp)
                        Text("Attempts: ${pending.attempts}", fontSize = 15.sp, color = TableServeNavy)
                        Spacer(Modifier.height(8.dp))
                        BigOutlineButton("Remove from queue", onClick = { vm.dropQueuedOrder(pending.localId) })
                    }
                }
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}

@Composable
fun SettingsScreen(vm: WaiterViewModel, nav: NavController) {
    val state by vm.state.collectAsState()
    var baseUrl by remember { mutableStateOf(state.session.baseUrl) }
    var slug by remember { mutableStateOf(state.session.slug) }
    Column(Modifier.fillMaxSize()) {
        TopBar("⚙️ Settings", state, nav)
        MessageBanner(state, vm)
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Signed in as ${state.session.name} (${state.session.username} — ${state.session.role})", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
            Text("Restaurant: ${state.session.slug}", fontSize = 17.sp)
            OutlinedTextField(
                value = baseUrl, onValueChange = { baseUrl = it },
                label = { Text("Cloud server") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = slug, onValueChange = { slug = it.lowercase() },
                label = { Text("Restaurant slug") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            Text(
                "Changing the server or slug signs you out — your login belongs to one restaurant only, " +
                    "and the cloud rejects a token at any other restaurant.",
                fontSize = 15.sp, color = TableServeNavy,
            )
            BigButton("Save server & sign out", onClick = {
                vm.setServer(baseUrl, slug)
                vm.logout()
                nav.navigate(Routes.LOGIN) { popUpTo(Routes.FLOOR) { inclusive = true } }
            }, modifier = Modifier.fillMaxWidth())
            BigOutlineButton("📶 Offline queue (${state.pendingCount})", onClick = { nav.navigate(Routes.QUEUE) }, modifier = Modifier.fillMaxWidth())
            BigButton("Sign out", onClick = {
                vm.logout()
                nav.navigate(Routes.LOGIN) { popUpTo(Routes.FLOOR) { inclusive = true } }
            }, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(12.dp))
            Text(
                "About this app: TableServe Waiter v1.0.0 — native Kotlin + Jetpack Compose. " +
                    "Same cloud API as the web staff UI, same roles, PKR, no payment gateway. " +
                    "KDS is cook-only on the server, so waiters track order status here instead. " +
                    "The web 3D dish view is web-only and is not in this app.",
                fontSize = 15.sp, color = TableServeNavy,
            )
        }
    }
}
