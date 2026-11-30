// TableServe Waiter — navigation + shared tablet components.
package com.tableserve.waiter.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.tableserve.waiter.ui.screens.BillScreen
import com.tableserve.waiter.ui.screens.CallsScreen
import com.tableserve.waiter.ui.screens.FloorScreen
import com.tableserve.waiter.ui.screens.LoginScreen
import com.tableserve.waiter.ui.screens.OrdersScreen
import com.tableserve.waiter.ui.screens.QueueScreen
import com.tableserve.waiter.ui.screens.SettingsScreen
import com.tableserve.waiter.ui.screens.TableScreen
import com.tableserve.waiter.ui.screens.TakeOrderScreen
import com.tableserve.waiter.ui.theme.TableServeAmber
import com.tableserve.waiter.ui.theme.TableServeDanger
import com.tableserve.waiter.ui.theme.TableServeNavy
import com.tableserve.waiter.ui.theme.TableServeOrange
import com.tableserve.waiter.ui.theme.TableServeSuccess
import com.tableserve.waiter.ui.theme.TableServeTheme

object Routes {
    const val LOGIN = "login"
    const val FLOOR = "floor"
    const val TABLE = "table/{code}"
    const val TAKE_ORDER = "take-order/{code}"
    const val ORDERS = "orders"
    const val CALLS = "calls"
    const val BILL = "bill/{orderId}"
    const val QUEUE = "queue"
    const val SETTINGS = "settings"
    fun table(code: String) = "table/$code"
    fun takeOrder(code: String) = "take-order/$code"
    fun bill(orderId: Int) = "bill/$orderId"
}

@Composable
fun TableServeApp() {
    val vm: WaiterViewModel = viewModel()
    val state by vm.state.collectAsState()
    val nav = rememberNavController()
    TableServeTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            NavHost(
                navController = nav,
                startDestination = if (state.session.isLoggedIn) Routes.FLOOR else Routes.LOGIN,
            ) {
                composable(Routes.LOGIN) { LoginScreen(vm, onSignedIn = { nav.navigate(Routes.FLOOR) { popUpTo(Routes.LOGIN) { inclusive = true } } }) }
                composable(Routes.FLOOR) { FloorScreen(vm, nav) }
                composable(Routes.TABLE, arguments = listOf(navArgument("code") { type = NavType.StringType })) {
                    TableScreen(vm, nav, it.arguments?.getString("code") ?: "")
                }
                composable(Routes.TAKE_ORDER, arguments = listOf(navArgument("code") { type = NavType.StringType })) {
                    TakeOrderScreen(vm, nav, it.arguments?.getString("code") ?: "")
                }
                composable(Routes.ORDERS) { OrdersScreen(vm, nav) }
                composable(Routes.CALLS) { CallsScreen(vm, nav) }
                composable(Routes.BILL, arguments = listOf(navArgument("orderId") { type = NavType.IntType })) {
                    BillScreen(vm, nav, it.arguments?.getInt("orderId") ?: 0)
                }
                composable(Routes.QUEUE) { QueueScreen(vm, nav) }
                composable(Routes.SETTINGS) { SettingsScreen(vm, nav) }
            }
        }
    }
}

/** LIVE (green) / OFFLINE (red) badge — the waiter must always know which mode they are in. */
@Composable
fun LiveBadge(isOnline: Boolean, pendingCount: Int, modifier: Modifier = Modifier) {
    val text = when {
        !isOnline && pendingCount > 0 -> "OFFLINE • $pendingCount queued"
        !isOnline -> "OFFLINE"
        pendingCount > 0 -> "LIVE • $pendingCount queued"
        else -> "● LIVE"
    }
    val bg = if (isOnline) TableServeSuccess else TableServeDanger
    Surface(color = bg, shape = RoundedCornerShape(20.dp), modifier = modifier) {
        Text(text, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MessageBanner(state: WaiterUiState, vm: WaiterViewModel) {
    if (state.error != null) {
        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            onClick = { vm.clearMessage() },
        ) { Text("⚠ ${state.error}", color = TableServeDanger, fontSize = 17.sp, modifier = Modifier.padding(14.dp)) }
    }
    if (state.notice != null) {
        Card(
            colors = CardDefaults.cardColors(containerColor = Color(0xFFDCFCE7)),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            onClick = { vm.clearMessage() },
        ) { Text("✓ ${state.notice}", color = TableServeSuccess, fontSize = 17.sp, modifier = Modifier.padding(14.dp)) }
    }
}

@Composable
fun TopBar(title: String, state: WaiterUiState, nav: androidx.navigation.NavController, showBack: Boolean = true) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(16.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (showBack) {
                BigButton("← Back", onClick = { nav.popBackStack() })
            }
            Text(title, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = TableServeNavy, modifier = Modifier.padding(top = 8.dp))
        }
        LiveBadge(state.isOnline, state.pendingCount)
    }
}

@Composable
fun BigButton(text: String, onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 56.dp),
        colors = ButtonDefaults.buttonColors(containerColor = TableServeOrange),
        shape = RoundedCornerShape(14.dp),
    ) { Text(text, fontSize = 18.sp, fontWeight = FontWeight.Bold) }
}

@Composable
fun BigOutlineButton(text: String, onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier) {
    androidx.compose.material3.OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 56.dp),
        shape = RoundedCornerShape(14.dp),
    ) { Text(text, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TableServeOrange) }
}

/** Floor-status colour, same meanings as the web floor map. */
fun statusColor(status: String): Color = when (status) {
    "Free" -> TableServeSuccess
    "Ordered" -> TableServeOrange
    "Food Ready" -> TableServeAmber
    "Bill Requested" -> Color(0xFF7C3AED)
    "Needs Help" -> TableServeDanger
    else -> TableServeNavy
}
