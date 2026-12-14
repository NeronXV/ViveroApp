package com.intutec.viveroapp.feature.auth.presentation

import com.intutec.viveroapp.core.session.BackendSessionState
import com.intutec.viveroapp.core.session.UserSession

// Login screen state, produced by BackendAuthViewModel.
enum class AuthStatus { CHECKING, SIGNED_OUT, WORKING, AUTHENTICATED }

data class AuthUiState(
    val status: AuthStatus = AuthStatus.CHECKING,
    val email: String = "",
    val password: String = "",
    val passwordVisible: Boolean = false,
    val remoteConfigured: Boolean = false,
    val session: UserSession? = null,
    val backend: BackendSessionState = BackendSessionState(),
    val errorMessage: String? = null,
    val infoMessage: String? = null,
)
