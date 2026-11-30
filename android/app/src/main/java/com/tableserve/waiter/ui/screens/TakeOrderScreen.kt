// TableServe Waiter — take an order: menu as large dish cards, category chips,
// size picker, qty stepper, cart at the bottom. No 3D dish view here — that is
// web-only (Three.js); on the tablet the dish photo/emoji + price is the card.
// Sends to the kitchen live, or queues offline when there is no Wi-Fi.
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import com.tableserve.waiter.core.Dish
import com.tableserve.waiter.core.formatRs
import com.tableserve.waiter.ui.BigButton
import com.tableserve.waiter.ui.BigOutlineButton
import com.tableserve.waiter.ui.CartLine
import com.tableserve.waiter.ui.MessageBanner
import com.tableserve.waiter.ui.Routes
import com.tableserve.waiter.ui.TopBar
import com.tableserve.waiter.ui.WaiterViewModel
import com.tableserve.waiter.ui.theme.TableServeNavy
import com.tableserve.waiter.ui.theme.TableServeOrange
import com.tableserve.waiter.ui.theme.TableServeSurface

@Composable
fun TakeOrderScreen(vm: WaiterViewModel, nav: NavController, code: String) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.refreshMenu() }
    var category by remember { mutableStateOf("All") }
    var query by remember { mutableStateOf("") }
    var guestName by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var cart by remember { mutableStateOf<List<CartLine>>(emptyList()) }
    var sizePick by remember { mutableStateOf<Map<Int, String>>(emptyMap()) }

    val menu = state.menu
    val categories = listOf("All") + (menu?.categories ?: emptyList())
    val dishes = (menu?.dishes ?: emptyList()).filter {
        (category == "All" || it.category == category) &&
            (query.isBlank() || it.name.contains(query, ignoreCase = true) || it.description.contains(query, ignoreCase = true))
    }
    val cartTotal = cart.sumOf { it.lineTotal }

    Column(Modifier.fillMaxSize()) {
        TopBar("Take order — Table $code", state, nav)
        MessageBanner(state, vm)
        OutlinedTextField(
            value = query, onValueChange = { query = it },
            label = { Text("Search dishes") }, singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        LazyRow(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(categories) { cat ->
                BigOutlineButton(cat, onClick = { category = cat })
            }
        }
        if (menu == null) {
            Text("Loading menu…", fontSize = 18.sp, modifier = Modifier.padding(24.dp))
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 320.dp),
                modifier = Modifier.weight(1f).padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(dishes) { dish ->
                    DishCard(
                        dish = dish,
                        selectedSize = sizePick[dish.id] ?: dish.sizes.firstOrNull()?.label.orEmpty(),
                        onSize = { sizePick = sizePick + (dish.id to it) },
                        onAdd = {
                            val size = sizePick[dish.id] ?: dish.sizes.firstOrNull()?.label.orEmpty()
                            val existing = cart.firstOrNull { it.dish.id == dish.id && it.size == size }
                            cart = if (existing != null) {
                                cart.map { if (it === existing) it.copy(qty = it.qty + 1) else it }
                            } else {
                                cart + CartLine(dish, size, 1)
                            }
                        },
                    )
                }
            }
        }
        // Cart bar
        Card(
            colors = CardDefaults.cardColors(containerColor = TableServeSurface),
            modifier = Modifier.fillMaxWidth().padding(16.dp),
        ) {
            Column(Modifier.padding(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("🧾 Cart — ${cart.sumOf { it.qty }} item(s)", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text(formatRs(cartTotal), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
                }
                LazyColumn(modifier = Modifier.height(160.dp)) {
                    items(cart) { line ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${line.qty} × ${line.dish.name} (${line.size})", fontSize = 17.sp, modifier = Modifier.weight(1f))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                BigOutlineButton("−", onClick = {
                                    cart = if (line.qty <= 1) cart - line else cart.map { if (it === line) it.copy(qty = it.qty - 1) else it }
                                })
                                BigOutlineButton("+", onClick = { cart = cart.map { if (it === line) it.copy(qty = it.qty + 1) else it } })
                                Text(formatRs(line.lineTotal), fontSize = 17.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = guestName, onValueChange = { guestName = it },
                    label = { Text("Guest name (optional)") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = notes, onValueChange = { notes = it },
                    label = { Text("Kitchen notes (optional)") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                BigButton(
                    if (state.isOnline) "Send to kitchen — ${formatRs(cartTotal)}" else "Save offline — ${formatRs(cartTotal)}",
                    onClick = {
                        vm.placeOrder(code, cart.map { it.toNewOrderItem() }, guestName, notes) { ok ->
                            if (ok) nav.navigate(Routes.table(code)) { popUpTo(Routes.FLOOR) }
                        }
                    },
                    enabled = cart.isNotEmpty() && !state.isLoading,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun DishCard(dish: Dish, selectedSize: String, onSize: (String) -> Unit, onAdd: () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("${dish.emoji} ${dish.name}", fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(formatRs(dish.priceFor(selectedSize)), fontSize = 19.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
            }
            Text(dish.description, fontSize = 15.sp, color = TableServeNavy)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                Text(if (dish.veg) "🌱 Veg" else "🍗 Non-veg", fontSize = 15.sp)
                Text("🌶 ${dish.spice}", fontSize = 15.sp)
                Text("• ${dish.station}", fontSize = 15.sp)
                if (dish.deal.isNotBlank()) Text("🏷 ${dish.deal}", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
            }
            if (dish.sizes.size > 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    for (size in dish.sizes) {
                        BigOutlineButton(
                            "${size.label}${if (size.add > 0) " +${formatRs(size.add)}" else ""}",
                            onClick = { onSize(size.label) },
                        )
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            BigButton("+ Add to order", onClick = onAdd, modifier = Modifier.fillMaxWidth())
        }
    }
}
