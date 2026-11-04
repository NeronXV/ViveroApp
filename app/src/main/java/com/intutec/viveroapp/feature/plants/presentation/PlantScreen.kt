package com.intutec.viveroapp.feature.plants.presentation

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.intutec.viveroapp.core.designsystem.*
import java.io.File
import java.util.UUID

@Composable
fun PlantScreen(
    onBack: () -> Unit,
    vm: PlantViewModel = hiltViewModel()
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val p = state.selected
    val context = LocalContext.current
    var showCatalog by rememberSaveable { mutableStateOf(false) }
    var countQuantity by rememberSaveable(p?.id,p?.product,p?.baselineMovementId) { mutableStateOf("") }
    var countReason by rememberSaveable(p?.id,p?.product,p?.baselineMovementId) { mutableStateOf("") }
    var cameraPath by rememberSaveable { mutableStateOf<String?>(null) }
    var photoTarget by rememberSaveable { mutableStateOf("") }
    var chooseCategory by remember { mutableStateOf(false) }
    var choosePresentation by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var reload by remember { mutableStateOf(false) }
    var photoError by remember { mutableStateOf<String?>(null) }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) cameraPath?.let { vm.photo(Uri.parse(it), photoTarget) }
    }

    fun takePhoto() {
        try {
            val dir = File(context.filesDir, "product_images").apply { mkdirs() }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", File(dir, "camera-${UUID.randomUUID()}.jpg"))
            cameraPath = uri.toString()
            photoTarget = vm.photoTarget()
            camera.launch(uri)
        } catch (_: Exception) {
            photoError = "No se pudo abrir la cámara. Puedes elegir una foto de galería."
        }
    }

    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) takePhoto() else photoError = "Permite usar la cámara o elige una foto de galería."
    }

    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        uri?.let { vm.photo(it, photoTarget) }
    }

    // One preview per image/selection, reused on the publication step.
    val preview by produceState<android.graphics.Bitmap?>(null, p?.id, p?.product, p?.photoPath, p?.imageId, p?.hasImage) {
        value = null
        if(p != null) value = try { vm.preview(p) }
        catch(e: kotlinx.coroutines.CancellationException) { throw e }
        catch(_: Exception) { null }
    }
    val editable = !state.busy && !state.pending && (p?.status != "REVIEW" || state.canPublish) && p?.status !in listOf("LINKED", "PREPARED")

    BackHandler(p != null || state.busy) {
        if (!state.busy) leaving = true
    }

    Scaffold(
        topBar = {
            ViveroTopAppBar(
                title = if (p == null) "Plantas" else p.name.ifBlank { "Nueva planta" },
                onBack = { if (p != null && !state.busy) leaving = true else onBack() },
                eyebrow = "ADMINISTRACIÓN · FICHAS DE PLANTAS"
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if(p==null) ViveroSectionIntro(
                title = "Plantas por completar",
                subtitle = "Completa las fichas para el catálogo."
            ) else PlantStepIndicator(state.step, !state.busy && !state.pending, vm::step)

            state.error?.let { SalesNotice(it, critical = true) }
            state.message?.let { SalesNotice(it) }

            if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())

            if (state.pending) {
                Button(
                    onClick = vm::recover,
                    enabled = !state.busy,
                    shape = CircleShape
                ) {
                    Text("Comprobar guardado")
                }
            }

            if (!state.enabled) {
                SalesNotice("Inicia sesión con acceso a Plantas para continuar.", critical = true)
            } else if (p == null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = vm::create,
                        enabled = !state.busy && !state.pending,
                        shape = CircleShape,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Outlined.Add, null)
                        Spacer(Modifier.width(6.dp))
                        Text("Añadir planta", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = vm::retry,
                        enabled = !state.busy,
                        shape = CircleShape
                    ) {
                        Icon(Icons.Outlined.Refresh, null)
                    }
                }

                if (state.plants.isEmpty() && !state.busy) {
                    SalesEmpty(
                        title = "Sin plantas pendientes",
                        message = "No hay fichas pendientes por completar en esta lista."
                    )
                }

                Row {
                    TextButton(onClick={showCatalog=false}){Text("Por completar")}
                    TextButton(onClick={showCatalog=true}){Text("Catálogo")}
                    TextButton(onClick={vm.history()},enabled=!state.busy){Text("Historial")}
                }
                (if(showCatalog) state.catalogProducts else state.plants).forEach { plant ->
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    plant.name,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    if (plant.product) "En catálogo · revisar preparación para venta"
                                    else if (plant.hasImage) "Borrador · falta confirmar y publicar" else "Borrador · falta fotografía",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (plant.hasImage) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                )
                            }
                            Button(
                                onClick = { vm.select(plant) },
                                enabled = !state.busy && !state.pending,
                                shape = CircleShape
                            ) {
                                Text("Editar")
                            }
                        }
                    }
                }
            } else {
                // Step 1
                if (state.step == 1) {
                    Text(
                        "Identificación",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    OutlinedTextField(
                        value = p.name,
                        onValueChange = { vm.change(p.copy(name = it)) },
                        label = { Text("Nombre común") },
                        isError = "name" in state.fieldErrors,
                        supportingText = state.fieldErrors["name"]?.let { message -> { Text(message) } },
                        singleLine = true,
                        enabled = editable,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedButton(
                        onClick = { chooseCategory = true },
                        enabled = editable,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Outlined.Category, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Categoría: " + (state.categories.find { it.id == p.categoryId }?.name ?: "Seleccionar"), Modifier.weight(1f))
                        Icon(Icons.Outlined.ExpandMore, null, Modifier.size(18.dp))
                    }

                    state.fieldErrors["category"]?.let { Text(it, color=MaterialTheme.colorScheme.error, style=MaterialTheme.typography.bodySmall) }
                    if (!p.product && p.name.trim().length >= 3) {
                        val term = p.name.trim().split(Regex("\\s+")).firstOrNull { it.length >= 4 } ?: p.name.trim()
                        val matches = state.catalogProducts.filter {
                            it.name.contains(p.name.trim(), ignoreCase = true) || it.name.contains(term, ignoreCase = true)
                        }.take(4)

                        if (matches.isNotEmpty()) {
                            Text(
                                "¿Ya existe en el catálogo? Selecciona la coincidencia",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            matches.forEach { candidate ->
                                val thumbnail by produceState<android.graphics.Bitmap?>(null, candidate.imageId) {
                                    value = candidate.imageId?.let { runCatching { vm.preview(it) }.getOrNull() }
                                }
                                OutlinedButton(
                                    onClick = { vm.change(p.copy(linkProductId = if (p.linkProductId == candidate.id) null else candidate.id)) },
                                    enabled = editable,
                                    shape = RoundedCornerShape(14.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        if (thumbnail != null) {
                                            Image(
                                                thumbnail!!.asImageBitmap(),
                                                contentDescription = candidate.name,
                                                modifier = Modifier
                                                    .size(40.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                            )
                                        } else {
                                            Text("🌿")
                                        }
                                        Text(
                                            "${candidate.name} · ${candidate.presentation}${if (p.linkProductId == candidate.id) " ✓" else ""}",
                                            fontWeight = if (p.linkProductId == candidate.id) FontWeight.Bold else FontWeight.Normal
                                        )
                                    }
                                }
                            }
                        }
                    }

                    OutlinedTextField(value=p.scientificName,onValueChange={vm.change(p.copy(scientificName=it))},label={Text("Nombre científico (opcional)")},enabled=editable,modifier=Modifier.fillMaxWidth())
                    var details by remember { mutableStateOf(false) }
                    TextButton(onClick = { details = !details }) {
                        Text(if (details) "Menos opciones" else "Más opciones (descripción y código)")
                    }
                    if (details) {
                        OutlinedTextField(
                            value = p.description,
                            onValueChange = { vm.change(p.copy(description = it)) },
                            label = { Text("Cuidados o descripción") },
                            enabled = editable,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (!p.product) {
                            OutlinedTextField(
                                value = p.code,
                                onValueChange = { vm.change(p.copy(code = it)) },
                                label = { Text("Código interno (opcional)") },
                                singleLine = true,
                                enabled = editable,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }

                // Step 2
                if (state.step == 2) {
                    Text("Cuidados y presentación", style=MaterialTheme.typography.titleMedium, fontWeight=FontWeight.Bold)
                    OutlinedButton(onClick={choosePresentation=true},enabled=editable,shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()){
                        Icon(Icons.Outlined.Search,null,Modifier.size(18.dp));Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)){
                            Text("Presentación comercial",style=MaterialTheme.typography.labelSmall)
                            Text(p.presentation.ifBlank{"Buscar en el catálogo"})
                        }
                        Icon(Icons.Outlined.ExpandMore,null,Modifier.size(18.dp))
                    }
                    state.fieldErrors["presentation"]?.let { Text(it,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall) }
                    if(p.presentation.isNotBlank()&&p.presentationId==null)TextButton(onClick={vm.addPresentation()},enabled=editable){Text("Registrar presentación personalizada")}
                    PlantCareChoice("Exposición solar",p.light,listOf("Sol directo","Sol parcial","Luz indirecta","Sombra"),Icons.Outlined.WbSunny,editable){vm.change(p.copy(light=it))}
                    PlantCareChoice("Riego orientativo",p.watering,listOf("Diario","Cada 3 días","Cada 7 días","Cada 15 días","Cada 30 días"),Icons.Outlined.WaterDrop,editable){vm.change(p.copy(watering=it))}
                    Text("La frecuencia depende de la planta, el sustrato y el ambiente.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    PlantCareChoice("Ambiente recomendado",p.climate,listOf("Seco / Árido","Cálido","Templado","Húmedo / Tropical","Interior protegido"),Icons.Outlined.Home,editable){vm.change(p.copy(climate=it))}
                    OutlinedTextField(value=p.maximumHeightCm,onValueChange={vm.change(p.copy(maximumHeightCm=it))},label={Text("Altura máxima estimada (cm)")},supportingText={Text("Altura de la especie; no del envase.")},enabled=editable,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp))
                    OutlinedTextField(value=p.specialCare,onValueChange={vm.change(p.copy(specialCare=it))},label={Text("Cuidados especiales")},enabled=editable,minLines=2,modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp))
                    Text("Fotografía",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text(
                        if (p.photoPath != null) "Fotografía seleccionada; se enviará al guardar."
                        else if (p.hasImage) "La ficha ya tiene una fotografía. Puedes conservarla o reemplazarla."
                        else "Añade una foto clara para reconocer esta planta.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    if (preview == null && p.hasImage) {
                        Text("La fotografía está guardada. Si no carga, comprueba tu conexión.")
                    }

                    preview?.let {
                        Image(
                            it.asImageBitmap(),
                            contentDescription = if (p.photoPath != null) "Foto seleccionada" else "Foto guardada",
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(190.dp)
                                .clip(RoundedCornerShape(16.dp))
                        )
                    }

                    photoError?.let {
                        Text(it, color = MaterialTheme.colorScheme.error)
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = {
                                if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
                                    takePhoto()
                                else
                                    cameraPermission.launch(Manifest.permission.CAMERA)
                            },
                            enabled = editable,
                            shape = CircleShape
                        ) {
                            Icon(Icons.Outlined.PhotoCamera, null)
                            Spacer(Modifier.width(6.dp))
                            Text("Tomar foto")
                        }
                        OutlinedButton(
                            onClick = {
                                photoTarget = vm.photoTarget()
                                gallery.launch("image/*")
                            },
                            enabled = editable,
                            shape = CircleShape
                        ) {
                            Icon(Icons.Outlined.PhotoLibrary, null)
                            Spacer(Modifier.width(6.dp))
                            Text("Galería")
                        }
                    }
                }

                // Step 3
                if (state.step == 3) {
                    Text(
                        "Precio y publicación",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    PlantFormSummary(p.name,state.categories.find{it.id==p.categoryId}?.name?:"Sin categoría",p.presentation,p.scientificName,preview,
                        listOf(p.light,p.watering.takeIf{it.isNotBlank()}?.let{"Riego: $it · orientativo"}.orEmpty(),p.climate))
                    Text("Sucursal: ${state.branchName}",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    val directNew=state.canDirect&&!p.product&&!p.fromReceipt&&p.linkProductId==null
                    OutlinedTextField(
                        value = p.price,
                        onValueChange = { vm.change(p.copy(price = it)) },
                        label = { Text(if(directNew) "Precio de venta (MXN)" else "Precio de venta (opcional MXN)") },
                        isError = "price" in state.fieldErrors,
                        supportingText = { Text(state.fieldErrors["price"] ?: if(directNew) "Necesario para habilitar. Puedes guardar un borrador." else "Puedes confirmarlo después en la ficha.") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        enabled = editable && (!p.product || state.canPrice),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    )

                    if(state.canDirect&&!p.product&&!p.fromReceipt&&p.linkProductId==null){
                        OutlinedTextField(value=p.quantity,onValueChange={vm.change(p.copy(quantity=it))},label={Text("Cantidad inicial en esta sucursal")},isError="quantity" in state.fieldErrors,supportingText={Text(state.fieldErrors["quantity"]?:"Escribe 0 si no hay unidades. Se registra una sola vez.")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),enabled=editable,modifier=Modifier.fillMaxWidth())
                    }
                    Text(if(directNew) "Guardar y habilitar completa la ficha y registra la cantidad inicial una sola vez. La disponibilidad depende de esta sucursal y su control de inventario."
                        else "Confirmar conserva las existencias ya registradas. El precio y la preparación comercial se validan por sucursal.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    if (state.canPublish && p.status !in listOf("DISABLED", "LINKED", "PREPARED")) {
                        Button(
                            onClick = { vm.save(publish = true) },
                            enabled = editable && state.canPrice,
                            shape = CircleShape,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Outlined.Publish, null)
                            Spacer(Modifier.width(8.dp))
                            Text(if(state.canDirect&&!p.product&&!p.fromReceipt&&p.linkProductId==null) "Guardar y habilitar" else "Confirmar y publicar", fontWeight = FontWeight.Bold)
                        }
                    }
                }

                if(p.product){
                    TextButton(onClick={vm.history(p.id)},enabled=!state.busy){Text("Historial de esta planta")}
                    if(state.canDirect){
                        Text("Conteo directo · Registradas: "+p.quantity)
                        OutlinedTextField(value=countQuantity,onValueChange={countQuantity=it},label={Text("Cantidad contada")},enabled=editable,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number))
                        Text("Diferencia: "+(countQuantity.toLongOrNull()?.let { count->p.quantity.toDoubleOrNull()?.let { count-it } }?:"—"))
                        OutlinedTextField(value=countReason,onValueChange={countReason=it},label={Text("Motivo del ajuste")},enabled=editable)
                        Button(onClick={vm.count(countQuantity,countReason)},enabled=editable&&p.baselineMovementId!=null){Text("Aplicar ajuste")}
                    }
                }
                // Navigation buttons between steps
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (state.step > 1) {
                        TextButton(
                            onClick = { vm.step(state.step - 1) },
                            enabled = !state.busy
                        ) {
                            Text("← Paso anterior")
                        }
                    } else {
                        Spacer(Modifier.width(1.dp))
                    }

                    if (state.step < 3) {
                        Button(
                            onClick = { vm.step(state.step + 1) },
                            enabled = editable,
                            shape = CircleShape
                        ) {
                            Text("Continuar →")
                        }
                    }
                }

                HorizontalDivider()

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    TextButton(onClick = { vm.save(exit = true) }, enabled = editable) {
                        Text("Guardar borrador")
                    }
                    TextButton(onClick = { leaving = true }, enabled = !state.busy) {
                        Text("Volver a lista")
                    }
                }

                if (state.error != null && !state.pending) {
                    TextButton(onClick = { reload = true }, enabled = !state.busy) {
                        Text("Consultar versión guardada")
                    }
                }
            }
        }
    }

    state.history?.let { rows ->
        AlertDialog(onDismissRequest=vm::closeHistory,title={Text("Últimos 50 cambios · Sucursal actual")},text={Column(Modifier.verticalScroll(rememberScrollState())){if(rows.isEmpty())Text("Sin registros nuevos. Los movimientos anteriores siguen en Inventario.");rows.forEach{Text(it);HorizontalDivider()}}},confirmButton={TextButton(onClick=vm::closeHistory){Text("Cerrar")}})
    }
    if (chooseCategory) PlantCatalogPicker("Categoría",state.categories.map{it.id to it.name},p?.categoryId,
        onSelect={id,_->p?.let{vm.change(it.copy(categoryId=id))};chooseCategory=false},onDismiss={chooseCategory=false})
    if (choosePresentation) PlantCatalogPicker("Presentación comercial",state.presentations.map{it.id to it.label},p?.presentationId,
        onSelect={id,label->p?.let{vm.change(it.copy(presentationId=id,presentation=label))};choosePresentation=false},onDismiss={choosePresentation=false},
        onCustom={label->p?.let{vm.change(it.copy(presentation=label,presentationId=null))};choosePresentation=false})

    if (leaving) {
        AlertDialog(
            onDismissRequest = { leaving = false },
            title = { Text("Volver a la lista de plantas") },
            text = { Text("Puedes guardar antes de salir. Descartar elimina solo el avance local, nunca el inventario.") },
            confirmButton = {
                TextButton(
                    onClick = { leaving = false; vm.save(exit = true) },
                    enabled = editable
                ) {
                    Text("Guardar y salir")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { leaving = false; vm.close() },
                    enabled = !state.busy && !state.pending
                ) {
                    Text("Descartar avance local")
                }
            }
        )
    }

    if (reload) {
        AlertDialog(
            onDismissRequest = { reload = false },
            title = { Text("Cargar versión guardada") },
            text = { Text("Reemplazará los cambios locales por la ficha guardada en el servidor.") },
            confirmButton = {
                TextButton(onClick = { reload = false; vm.reload() }) {
                    Text("Cargar")
                }
            },
            dismissButton = {
                TextButton(onClick = { reload = false }) {
                    Text("Cancelar")
                }
            }
        )
    }
}
