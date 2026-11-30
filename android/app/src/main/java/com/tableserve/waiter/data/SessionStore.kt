// TableServe Waiter — persisted session (DataStore Preferences).
// Stores the cloud base URL, restaurant slug and the per-restaurant JWT.
// No password is ever stored: login re-asks for it after logout / expiry.
package com.tableserve.waiter.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(name = "tableserve_session")

data class Session(
    val baseUrl: String = TableServeDefaults.BASE_URL,
    val slug: String = "spice-house",
    val token: String? = null,
    val username: String = "",
    val role: String = "",
    val name: String = "",
) {
    val isLoggedIn: Boolean get() = token != null
}

object TableServeDefaults {
    /** Default cloud. Changeable on the login screen / Settings — never hard-coded elsewhere. */
    const val BASE_URL = "http://72.61.115.120:8110"
}

class SessionStore(private val context: Context) {
    private val baseUrlKey = stringPreferencesKey("base_url")
    private val slugKey = stringPreferencesKey("slug")
    private val tokenKey = stringPreferencesKey("token")
    private val usernameKey = stringPreferencesKey("username")
    private val roleKey = stringPreferencesKey("role")
    private val nameKey = stringPreferencesKey("name")

    val session: Flow<Session> = context.sessionDataStore.data.map { p ->
        Session(
            baseUrl = p[baseUrlKey] ?: TableServeDefaults.BASE_URL,
            slug = p[slugKey] ?: "spice-house",
            token = p[tokenKey],
            username = p[usernameKey] ?: "",
            role = p[roleKey] ?: "",
            name = p[nameKey] ?: "",
        )
    }

    suspend fun saveLogin(baseUrl: String, slug: String, token: String, username: String, role: String, name: String) {
        context.sessionDataStore.edit { p ->
            p[baseUrlKey] = baseUrl
            p[slugKey] = slug
            p[tokenKey] = token
            p[usernameKey] = username
            p[roleKey] = role
            p[nameKey] = name
        }
    }

    suspend fun saveServer(baseUrl: String, slug: String) {
        context.sessionDataStore.edit { p ->
            p[baseUrlKey] = baseUrl
            p[slugKey] = slug
        }
    }

    suspend fun clear() {
        context.sessionDataStore.edit { p ->
            p.remove(tokenKey)
            p.remove(usernameKey)
            p.remove(roleKey)
            p.remove(nameKey)
        }
    }
}
