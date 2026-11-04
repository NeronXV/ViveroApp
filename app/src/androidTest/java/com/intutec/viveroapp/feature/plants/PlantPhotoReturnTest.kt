package com.intutec.viveroapp.feature.plants

import android.content.ContextWrapper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModelStore
import androidx.test.platform.app.InstrumentationRegistry
import com.intutec.viveroapp.core.model.UserRole
import com.intutec.viveroapp.core.session.*
import com.intutec.viveroapp.feature.plants.domain.*
import com.intutec.viveroapp.feature.plants.presentation.PlantViewModel
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.UUID

/** Synthetic JPEG and in-memory gateway only: no login, API, Room or publication. */
class PlantPhotoReturnTest {
    private class Gateway : PlantGateway {
        var work:PlantWork?=PlantWork(name="Planta de ensayo",presentation="Maceta")
        override suspend fun list()=PlantList(emptyList(),emptyList(),emptyList())
        override suspend fun open(plant:PlantWork)=plant
        override suspend fun remember(plant:PlantWork?){work=plant}
        override suspend fun remembered()=work
        override suspend fun hasPending()=false
        override suspend fun recover():PlantWork?=null
        override suspend fun save(plant:PlantWork,publish:Boolean):PlantWork=error("No se permiten escrituras remotas en esta prueba")
    }

    @Test fun cameraFileIsImportedAfterPermissionRefreshWithoutResettingForm()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext
        val directory=File(app.cacheDir,"photo-return-test-${UUID.randomUUID()}").apply{mkdirs()}
        val context=object:ContextWrapper(app){override fun getFilesDir():File=directory}
        val source=File(File(app.filesDir,"product_images").apply{mkdirs()},"test-camera-${UUID.randomUUID()}.jpg")
        val store=ViewModelStore()
        try {
            val bitmap=Bitmap.createBitmap(80,120,Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(android.graphics.Color.GREEN)
            source.outputStream().use{assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG,90,it))}
            bitmap.recycle()
            val uri=FileProvider.getUriForFile(app,"${app.packageName}.fileprovider",source)
            val sessions=SessionStore()
            val ready=BackendSessionState(
                BackendSession("t".repeat(43),2,System.currentTimeMillis()+3600000),
                BackendAccessContext(BackendUser(2,"test@example.invalid","Ensayo"),"ACTIVE",
                    BackendRole(1,UserRole.OWNER,"Dueño"),BackendBranch(3,"TEST","Ensayo",true),setOf("MANAGE_PRODUCTS")),
                BackendAuthStatus.AUTHENTICATED,BackendAccessStatus.READY)
            val gateway=Gateway()
            val vm=withContext(Dispatchers.Main){
                sessions.beginBackendChange(ready)
                PlantViewModel(gateway,sessions,context).also{store.put("plants",it)}
            }
            withTimeout(10000){vm.state.first{it.enabled&&!it.busy&&it.selected!=null}}
            withContext(Dispatchers.Main){vm.step(2)}
            val target=vm.photoTarget()
            withContext(Dispatchers.Main){sessions.beginBackendChange(ready.copy(context=null,accessStatus=BackendAccessStatus.LOADING))}
            withTimeout(10000){vm.state.first{!it.enabled}}
            withContext(Dispatchers.Main){vm.photo(uri,target)}
            assertNull(gateway.work?.photoPath)
            withContext(Dispatchers.Main){sessions.beginBackendChange(ready)}
            val result=withTimeout(10000){vm.state.first{!it.busy&&(it.selected?.photoPath!=null||it.error!=null)}}
            assertNull(result.error)
            assertEquals(2,result.step)
            assertEquals("Planta de ensayo",result.selected?.name)
            assertEquals(target,vm.photoTarget())
            assertEquals(result.selected,gateway.work)
            val photo=File(requireNotNull(result.selected?.photoPath))
            assertTrue(photo.canonicalPath.startsWith(directory.canonicalPath+File.separator))
            assertTrue(photo.length()>0)
            val decoded=BitmapFactory.decodeFile(photo.absolutePath)
            assertNotNull(decoded)
            assertEquals(80,decoded.width);assertEquals(120,decoded.height)
            decoded.recycle()
        } finally {
            withContext(Dispatchers.Main){store.clear()}
            source.delete()
            // Only this test's unique directory contains these generated images.
            directory.resolve("product_images").listFiles()?.forEach{it.delete()}
            directory.resolve("product_images").delete()
            directory.delete()
        }
    }
}
