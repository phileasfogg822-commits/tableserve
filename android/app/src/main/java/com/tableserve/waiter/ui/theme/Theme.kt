// TableServe Waiter — MenuLink orange theme (same as the web staff UI).
// Primary orange #f97316 / #ff6a00, white background, dark navy text, rounded cards.
package com.tableserve.waiter.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val TableServeOrange = Color(0xFFF97316)
val TableServeOrangeDeep = Color(0xFFFF6A00)
val TableServeNavy = Color(0xFF0F2040)
val TableServeNavySoft = Color(0xFF334155)
val TableServeBackground = Color(0xFFFFFFFF)
val TableServeSurface = Color(0xFFFFF7ED)
val TableServeSuccess = Color(0xFF15803D)
val TableServeDanger = Color(0xFFB91C1C)
val TableServeAmber = Color(0xFFB45309)

private val LightColors = lightColorScheme(
    primary = TableServeOrange,
    onPrimary = Color.White,
    secondary = TableServeOrangeDeep,
    background = TableServeBackground,
    onBackground = TableServeNavy,
    surface = TableServeBackground,
    onSurface = TableServeNavy,
    surfaceVariant = TableServeSurface,
    onSurfaceVariant = TableServeNavySoft,
    error = TableServeDanger,
)

private val DarkColors = darkColorScheme(
    primary = TableServeOrange,
    onPrimary = Color.White,
    secondary = TableServeOrangeDeep,
    background = Color(0xFF111827),
    onBackground = Color.White,
    surface = Color(0xFF1F2937),
    onSurface = Color.White,
    surfaceVariant = Color(0xFF374151),
    onSurfaceVariant = Color(0xFFD1D5DB),
    error = Color(0xFFF87171),
)

private val AppShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
)

private val AppTypography = Typography(
    // Tablet-first: body text stays large enough to read at arm's length.
    bodyLarge = TextStyle(fontSize = 18.sp, color = TableServeNavy),
    bodyMedium = TextStyle(fontSize = 16.sp, color = TableServeNavy),
    titleLarge = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold, color = TableServeNavy),
    titleMedium = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TableServeNavy),
    labelLarge = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun TableServeTheme(darkTheme: Boolean = false, content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = AppTypography,
        shapes = AppShapes,
        content = content,
    )
}
