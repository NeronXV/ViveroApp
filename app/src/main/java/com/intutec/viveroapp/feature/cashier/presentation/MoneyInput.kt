package com.intutec.viveroapp.feature.cashier.presentation

// Parses a peso amount typed by staff ("150", "150.5", "150.50") into cents.
internal fun String.parseMxnCents(): Long? {
    if (isBlank()) return null
    val parts = split('.')
    if (parts.size > 2 || parts[0].isEmpty() || parts.any { part -> part.any { !it.isDigit() } }) return null
    val pesos = parts[0].toLongOrNull() ?: return null
    val cents = when (val fraction = parts.getOrNull(1).orEmpty()) {
        "" -> 0L
        else -> fraction.padEnd(2, '0').takeIf { it.length == 2 }?.toLongOrNull() ?: return null
    }
    return runCatching { Math.addExact(Math.multiplyExact(pesos, 100L), cents) }.getOrNull()
}
