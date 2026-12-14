package com.intutec.viveroapp.navigation

import kotlinx.serialization.Serializable

@Serializable data object SplashRoute
@Serializable data object LoginRoute
@Serializable data object PasswordResetRoute
@Serializable data object HomeRoute
@Serializable data object CatalogRoute
@Serializable data object CartRoute
@Serializable data class CashierQueueRoute(val completedFolio: String? = null)
@Serializable data class InventoryRoute(
    val productId: String? = null,
    val initialAction: String? = null,
)
@Serializable data class BackendHistoryRoute(val kind: String = "SALES", val id: Long? = null)
@Serializable data object PlantsRoute
