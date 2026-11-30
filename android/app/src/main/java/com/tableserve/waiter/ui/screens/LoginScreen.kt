// TableServe Waiter — login screen.
// Restaurant slug + username + password, per-waiter JWT. Big touch targets for
// a tablet a waiter carries. Demo logins are pre-filled as one-tap chips —
// they are DEMO credentials from the cloud README, not secrets.
package com.tableserve.waiter.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tableserve.waiter.ui.BigButton
import com.tableserve.waiter.ui.BigOutlineButton
import com.tableserve.waiter.ui.MessageBanner
import com.tableserve.waiter.ui.WaiterViewModel
import com.tableserve.waiter.ui.theme.TableServeNavy
import com.tableserve.waiter.ui.theme.TableServeOrange

private data class DemoLogin(val label: String, val slug: String, val username: String, val password: String)

private val DEMOS = listOf(
    DemoLogin("Spice House — Waiter 1 (Tables 01–04)", "spice-house", "waiter1", "waiter123"),
    DemoLogin("Spice House — Waiter 2 (Tables 05–08)", "spice-house", "waiter2", "waiter123"),
    DemoLogin("Spice House — Cook (KDS only)", "spice-house", "cook", "cook123"),
    DemoLogin("Spice House — Cashier (bills)", "spice-house", "cashier", "cashier123"),
    DemoLogin("Lahore Grill — Waiter 1 (Tables 01–04)", "lahore-grill", "waiter1", "waiter123"),
)

@Composable
fun LoginScreen(vm: WaiterViewModel, onSignedIn: () -> Unit) {
    val state by vm.state.collectAsState()
    var baseUrl by remember { mutableStateOf(state.session.baseUrl) }
    var slug by remember { mutableStateOf(state.session.slug) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("🍽️ TableServe", fontSize = 40.sp, fontWeight = FontWeight.Bold, color = TableServeOrange)
        Text("Waiter — sign in to your restaurant", fontSize = 20.sp, color = TableServeNavy)
        Spacer(Modifier.height(24.dp))
        MessageBanner(state, vm)

        OutlinedTextField(
            value = baseUrl, onValueChange = { baseUrl = it },
            label = { Text("Cloud server") }, placeholder = { Text("http://72.61.115.120:8110") },
            singleLine = true, modifier = Modifier.fillMaxWidth(0.85f),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = slug, onValueChange = { slug = it.lowercase() },
            label = { Text("Restaurant slug") }, placeholder = { Text("spice-house") },
            singleLine = true, modifier = Modifier.fillMaxWidth(0.85f),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = username, onValueChange = { username = it },
            label = { Text("Username") }, placeholder = { Text("waiter1") },
            singleLine = true, modifier = Modifier.fillMaxWidth(0.85f),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password, onValueChange = { password = it },
            label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(0.85f),
        )
        Spacer(Modifier.height(20.dp))
        if (state.isLoading) {
            CircularProgressIndicator()
        } else {
            BigButton(
                "Sign in",
                onClick = {
                    vm.setServer(baseUrl, slug)
                    vm.login(username, password) { ok -> if (ok) onSignedIn() }
                },
                enabled = username.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth(0.85f),
            )
        }
        Spacer(Modifier.height(28.dp))
        Text("Demo logins (tap to fill in)", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TableServeNavy)
        Spacer(Modifier.height(8.dp))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth(0.85f)) {
            for (demo in DEMOS) {
                BigOutlineButton(
                    demo.label,
                    onClick = {
                        baseUrl = state.session.baseUrl
                        slug = demo.slug
                        username = demo.username
                        password = demo.password
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(
            "Your login only shows your own tables. The server enforces this — " +
                "another waiter's tables never appear, even if you guess the table code.",
            fontSize = 15.sp, color = TableServeNavy,
        )
    }
}
