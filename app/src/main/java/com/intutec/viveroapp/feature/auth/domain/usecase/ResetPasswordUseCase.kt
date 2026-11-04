package com.intutec.viveroapp.feature.auth.domain.usecase

import com.intutec.viveroapp.feature.auth.domain.repository.BackendAuthGateway
import javax.inject.Inject

class ResetPasswordUseCase @Inject constructor(private val gateway: BackendAuthGateway) {
    suspend operator fun invoke(email: String, code: String, password: String): Result<Unit> =
        gateway.resetPassword(email, code, password)
}
