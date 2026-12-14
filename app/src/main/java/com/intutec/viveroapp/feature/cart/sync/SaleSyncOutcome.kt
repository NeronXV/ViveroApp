package com.intutec.viveroapp.feature.cart.sync

sealed interface SaleSyncOutcome {
    data object Synced : SaleSyncOutcome
    data object AlreadyClaimed : SaleSyncOutcome
    data object SessionUnavailable : SaleSyncOutcome
    data class Pending(val message: String) : SaleSyncOutcome
    data class Failed(val message: String) : SaleSyncOutcome
}
