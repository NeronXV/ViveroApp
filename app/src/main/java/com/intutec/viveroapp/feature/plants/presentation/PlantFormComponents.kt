package com.intutec.viveroapp.feature.plants.presentation

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalFlorist
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun PlantStepIndicator(step: Int, enabled: Boolean, onStep: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("Identificar", "Cuidados", "Publicar").forEachIndexed { index, title ->
            val number = index + 1
            Surface(
                color = if (step == number) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant,
                contentColor = if (step == number) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.weight(1f).selectable(step == number, enabled = enabled && number <= step, role = Role.Tab, onClick = { onStep(number) })
            ) {
                Column(Modifier.padding(horizontal = 4.dp, vertical = 9.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(if (number < step) "✓" else number.toString(), style = MaterialTheme.typography.labelMedium)
                    Text(title, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
internal fun PlantCareChoice(label: String, value: String, options: List<String>, icon: ImageVector, enabled: Boolean, onChange: (String) -> Unit) {
    var customMode by rememberSaveable(label) { mutableStateOf(false) }
    val custom = customMode || value.isNotBlank() && value !in options
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Icon(icon, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
            Text(label, style = MaterialTheme.typography.titleSmall)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            (listOf("") + options).forEach { option ->
                FilterChip(
                    selected = !custom && value == option,
                    onClick = { customMode = false; onChange(option) }, enabled = enabled,
                    label = { Text(option.ifBlank { "Sin dato" }) },
                    modifier = Modifier.defaultMinSize(minHeight = 44.dp)
                )
            }
            FilterChip(selected = custom, onClick = { customMode = true; if (value in options) onChange("") }, enabled = enabled,
                label = { Text("Personalizado") }, modifier = Modifier.defaultMinSize(minHeight = 44.dp))
        }
        if (custom) OutlinedTextField(value = value, onValueChange = onChange, label = { Text("$label personalizado") },
            enabled = enabled, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp))
    }
}

@Composable
internal fun PlantCatalogPicker(title: String, options: List<Pair<Long, String>>, selected: Long?, onSelect: (Long, String) -> Unit, onDismiss: () -> Unit, onCustom: ((String) -> Unit)? = null) {
    var query by rememberSaveable(title) { mutableStateOf("") }
    val filtered = options.filter { it.second.contains(query.trim(), ignoreCase = true) }
    AlertDialog(onDismissRequest = onDismiss, title = { Text(title) }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(value = query, onValueChange = { query = it }, label = { Text("Buscar") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            LazyColumn(Modifier.heightIn(max = 280.dp)) {
                items(filtered, key = { it.first }) { (id, name) ->
                    Row(Modifier.fillMaxWidth().selectable(selected == id, role = Role.RadioButton, onClick = { onSelect(id, name) }).padding(vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = selected == id, onClick = null)
                        Text(name, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    }
                }
                if (filtered.isEmpty()) item { Text("No hay coincidencias.", style = MaterialTheme.typography.bodyMedium) }
            }
            if (onCustom != null && query.isNotBlank() && options.none { it.second.equals(query.trim(), true) }) {
                TextButton(onClick = { onCustom(query.trim()) }) { Text("Usar «${query.trim()}» como texto personalizado") }
            }
        }
    }, confirmButton = { TextButton(onClick = onDismiss) { Text("Cerrar") } })
}

@Composable
internal fun PlantFormSummary(name: String, category: String, presentation: String, scientificName: String, photo: Bitmap?, care: List<String>) {
    Surface(color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = .45f), shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (photo != null) Image(photo.asImageBitmap(), "Fotografía de $name", contentScale = ContentScale.Crop,
                modifier = Modifier.size(76.dp, 96.dp).clip(RoundedCornerShape(10.dp)))
            else Icon(Icons.Outlined.LocalFlorist, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(44.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Vista previa de la ficha", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(name.ifBlank { "Nombre pendiente" }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                if (scientificName.isNotBlank()) Text(scientificName, style = MaterialTheme.typography.bodySmall)
                Text("$category · ${presentation.ifBlank { "Presentación pendiente" }}", style = MaterialTheme.typography.bodySmall)
                care.filter { it.isNotBlank() }.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}
