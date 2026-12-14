package com.intutec.viveroapp.feature.home

import com.intutec.viveroapp.feature.home.domain.model.DashboardModule
import com.intutec.viveroapp.feature.home.presentation.onHomeModuleClick
import org.junit.Assert.assertEquals
import org.junit.Test

// Kept from the legacy dashboard tests: the live BackendHomeScreen still routes
// its quick accesses through onHomeModuleClick.
class HomeModuleNavigationTest {
    private fun open(id: String): Map<String, Int> {
        val opens = mutableMapOf<String, Int>()
        fun count(key: String): () -> Unit = { opens[key] = (opens[key] ?: 0) + 1 }
        onHomeModuleClick(
            DashboardModule(id, id, "", true),
            onCatalogClick = count("catalog"),
            onCartClick = count("cart"),
            onCashierClick = count("cashier"),
            onInventoryClick = count("inventory"),
            onReportsClick = count("reports"),
            onMySalesClick = count("mysales"),
            onProductsClick = count("products"),
            onStaffClick = count("staff"),
        )
        return opens
    }

    @Test fun `each module invokes only its own callback`() {
        for (id in listOf("catalog", "cart", "cashier", "inventory", "reports", "mysales", "products", "staff")) {
            assertEquals(mapOf(id to 1), open(id))
        }
    }

    @Test fun `unknown module does nothing`() {
        assertEquals(emptyMap<String, Int>(), open("unknown"))
    }
}
