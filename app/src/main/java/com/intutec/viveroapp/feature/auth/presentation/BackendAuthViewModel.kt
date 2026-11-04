package com.intutec.viveroapp.feature.auth.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.intutec.viveroapp.feature.auth.domain.usecase.ResetPasswordUseCase
import com.intutec.viveroapp.core.session.*
import com.intutec.viveroapp.feature.auth.domain.repository.BackendAuthGateway
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import javax.inject.Provider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

@HiltViewModel
class BackendAuthViewModel @Inject constructor(
    gateway: Provider<BackendAuthGateway>,
    private val recovery: Provider<ResetPasswordUseCase>,
    sessions: SessionStore,
) : ViewModel() {
    private val _passwordChange = MutableStateFlow(BackendPasswordChangeState())
    val passwordChange = _passwordChange.asStateFlow()
    private val repository = runCatching { gateway.get() }.getOrNull()
    private val _uiState = MutableStateFlow(AuthUiState(status = AuthStatus.SIGNED_OUT, remoteConfigured = repository != null,
        errorMessage = if (repository == null) "Configura la URL pública del Backend API." else null))
    val uiState = _uiState.asStateFlow()
    private var action: Job? = null
    init {
        // No UUID identity or Supabase session is granted to API consumers.
        sessions.update(null)
        repository?.let { repo ->
            viewModelScope.launch { repo.monitorExpiry() }
            viewModelScope.launch {
                repo.state.collect { state -> _uiState.update {
                    it.copy(backend = state, password = if (state.session != null) "" else it.password,
                        status = when (state.status) {
                            BackendAuthStatus.AUTHENTICATED -> AuthStatus.AUTHENTICATED
                            BackendAuthStatus.AUTHENTICATING -> AuthStatus.WORKING
                            BackendAuthStatus.ANONYMOUS -> AuthStatus.SIGNED_OUT
                        }, errorMessage = state.error)
                } }
            }
        }
    }
    fun onEmailChanged(value: String) = _uiState.update { it.copy(email = value, errorMessage = null, infoMessage = null) }
    fun onPasswordChanged(value: String) = _uiState.update { it.copy(password = value, errorMessage = null) }
    fun togglePasswordVisibility() = _uiState.update { it.copy(passwordVisible = !it.passwordVisible) }
    fun clearMessages() = _uiState.update { it.copy(errorMessage = null, infoMessage = null) }
    fun signIn() {
        val repo = repository ?: return
        if (action?.isActive == true || repo.state.value.session != null) return
        val state = _uiState.value
        action = viewModelScope.launch {
            repo.signIn(state.email, state.password)
            _uiState.update { it.copy(password = "") }
        }
    }
    fun refresh() {
        val repo = repository ?: return
        if (repo.state.value.session == null || action?.isActive == true) return
        action = viewModelScope.launch { repo.refresh() }
    }
    fun signOut() {
        val repo = repository ?: return
        action?.cancel()
        action = viewModelScope.launch {
            val result = repo.signOut()
            _uiState.update { it.copy(password = "", infoMessage = result.exceptionOrNull()?.message) }
        }
    }
    fun clearPasswordChange() { if (!_passwordChange.value.working) _passwordChange.value = BackendPasswordChangeState() }
    fun changePassword(current: String, next: String) {
        val repo = repository ?: return
        if (action?.isActive == true || repo.state.value.session == null) return
        _passwordChange.value = BackendPasswordChangeState(working = true)
        action = viewModelScope.launch {
            try {
                val result = repo.changePassword(current, next)
                _passwordChange.value = BackendPasswordChangeState(error = result.exceptionOrNull()?.message)
                if (result.isSuccess) _uiState.update { it.copy(password = "", passwordVisible = false,
                    infoMessage = "Contraseña actualizada. Inicia sesión con tu nueva contraseña.") }
                else if (repo.state.value.session == null) _uiState.update { it.copy(password = "", infoMessage = result.exceptionOrNull()?.message) }
            } finally { _passwordChange.update { it.copy(working = false) } }
        }
    }
    private val _recoveryState = MutableStateFlow(BackendPasswordRecoveryState())
    val recoveryState = _recoveryState.asStateFlow()
    fun clearRecovery() { if (!_recoveryState.value.working) _recoveryState.value = BackendPasswordRecoveryState() }
    fun resetPassword(email: String, code: String, next: String) {
        if (repository == null || action?.isActive == true || repository.state.value.session != null) return
        _recoveryState.value = BackendPasswordRecoveryState(working = true)
        action = viewModelScope.launch {
            try {
                val result = recovery.get()(email, code, next)
                _recoveryState.value = BackendPasswordRecoveryState(success = result.isSuccess, error = result.exceptionOrNull()?.message)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { _recoveryState.value = BackendPasswordRecoveryState(error = "No se confirmó el cambio. Consulta al administrador antes de repetir.") }
            finally { _recoveryState.update { it.copy(working = false) } }
        }
    }
}

data class BackendPasswordChangeState(val working: Boolean = false, val error: String? = null)
data class BackendPasswordRecoveryState(val working: Boolean = false, val success: Boolean = false, val error: String? = null)
