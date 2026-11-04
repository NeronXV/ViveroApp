package com.intutec.viveroapp.feature.auth.presentation

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.intutec.viveroapp.core.designsystem.*

@Composable
fun PasswordResetScreen(
    initialEmail: String,
    configured: Boolean,
    state: BackendPasswordRecoveryState,
    onSubmit: (String, String, String) -> Unit,
    onBack: () -> Unit,
) {
    // Secrets are ephemeral: never rememberSaveable, SavedState or Room.
    var email by remember { mutableStateOf(initialEmail) }
    var code by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    var validation by remember { mutableStateOf<String?>(null) }
    BackHandler(enabled = state.working) { }
    DisposableEffect(Unit) { onDispose { code = ""; password = ""; confirmation = "" } }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = { ViveroTopAppBar(title = "Recuperar acceso", onBack = { if (!state.working) onBack() }, eyebrow = "SEGURIDAD") },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            LightBotanicalBackdrop(Modifier.fillMaxSize())
            Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 500.dp).fillMaxWidth()) {
                    DulcineaWordmark()
                    Spacer(Modifier.height(24.dp))
                    ViveroCard(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            ViveroSectionIntro(title = if (state.success) "Contraseña actualizada" else "Volvamos a tu cuenta",
                                subtitle = if (state.success) "Inicia sesión con tu nueva contraseña. Tus sesiones anteriores se cerraron."
                                    else "Pide un código temporal a un administrador en el vivero. Vence en 5 minutos y solo puede usarse una vez.", eyebrow = "RECUPERACIÓN PRESENCIAL")
                            if (state.success) {
                                Button(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text("Volver a iniciar sesión") }
                            } else {
                                OutlinedTextField(value = email, onValueChange = { email = it; validation = null }, label = { Text("Correo de acceso") }, singleLine = true,
                                    enabled = !state.working, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(value = code, onValueChange = { if (it.length <= 32) code = it; validation = null }, label = { Text("Código temporal") }, singleLine = true,
                                    enabled = !state.working, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii), modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(value = password, onValueChange = { password = it; validation = null }, label = { Text("Nueva contraseña") }, singleLine = true,
                                    supportingText = { Text("De 15 a 128 caracteres. Puedes usar una frase.") }, visualTransformation = PasswordVisualTransformation(),
                                    enabled = !state.working, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(value = confirmation, onValueChange = { confirmation = it; validation = null }, label = { Text("Confirmar contraseña") }, singleLine = true,
                                    visualTransformation = PasswordVisualTransformation(), enabled = !state.working,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                                (validation ?: state.error)?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                                Button(onClick = {
                                    val normalizedCode = code.uppercase(java.util.Locale.ROOT).replace(" ", "").replace("-", "")
                                    validation = when {
                                        email.trim().length !in 3..254 || !email.contains('@') -> "Escribe tu correo de acceso."
                                        !Regex("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$").matches(normalizedCode) -> "Escribe los 12 caracteres del código."
                                        password.codePointCount(0, password.length) !in 15..128 || password.contains('\u0000') -> "Usa una contraseña de 15 a 128 caracteres."
                                        password != confirmation -> "Las contraseñas deben coincidir."
                                        else -> null
                                    }
                                    if (validation == null) {
                                        val submitted = password
                                        password = ""; confirmation = ""; code = ""
                                        onSubmit(email.trim(), normalizedCode, submitted)
                                    }
                                }, enabled = configured && !state.working, modifier = Modifier.fillMaxWidth().height(54.dp)) {
                                    if (state.working) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                                    else Text("Guardar nueva contraseña", fontWeight = FontWeight.Bold)
                                }
                                if (!configured) Text("Disponible al conectar el servicio.", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }
}
