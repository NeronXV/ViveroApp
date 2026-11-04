package com.intutec.viveroapp.feature.plants

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModelStore
import com.intutec.viveroapp.MainDispatcherRule
import com.intutec.viveroapp.core.session.SessionStore
import com.intutec.viveroapp.core.session.BackendAccessStatus
import com.intutec.viveroapp.feature.cart.activeBackend
import com.intutec.viveroapp.feature.plants.domain.*
import com.intutec.viveroapp.feature.plants.presentation.PlantViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`

@OptIn(ExperimentalCoroutinesApi::class)
class PlantViewModelTest {
    @get:Rule val dispatcher = MainDispatcherRule()

    private class Gateway : PlantGateway {
        var work: PlantWork? = PlantWork(id=9, product=true, name="Ficus", categoryId=1, presentation="Maceta", status="PENDING")
        var published = false
        var failList = false
        override suspend fun list():PlantList {
            check(!failList){"Sin conexión"}
            return PlantList(emptyList(), emptyList(), if(published) listOf(PlantWork(id=9,product=true,name="Ficus")) else emptyList())
        }
        override suspend fun open(plant: PlantWork) = plant
        override suspend fun save(plant: PlantWork, publish: Boolean): PlantWork {
            published=publish
            return plant.copy(readyForSale=false,needsInitialCount=true)
        }
        override suspend fun recover(): PlantWork? = null
        override suspend fun hasPending() = false
        override suspend fun remember(plant: PlantWork?) { work=plant }
        override suspend fun remembered() = work
    }

    @Test fun confirmedProductReturnsToListAndExplainsPendingInventory() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS","MANAGE_PRICES","PUBLISH_CATALOGING"))
        val gateway=Gateway()
        val store=ViewModelStore()
        val vm=PlantViewModel(gateway,sessions,mock(Context::class.java))
        store.put("plants",vm)
        try {
            runCurrent()
            vm.save(publish=true)
            runCurrent()
            assertNull(vm.state.value.selected)
            assertNull(gateway.work)
            assertEquals(1,vm.state.value.catalogProducts.size)
            assertTrue(vm.state.value.message!!.contains("Falta confirmar el conteo inicial"))
            assertFalse(vm.state.value.busy)
            assertNull(vm.state.value.error)
        } finally { store.clear() }
    }

    @Test fun returningBetweenStepsPreservesCareAndPresentationIdentifiers() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS","MANAGE_PRICES","PUBLISH_CATALOGING"))
        val gateway=Gateway()
        val store=ViewModelStore()
        val vm=PlantViewModel(gateway,sessions,mock(Context::class.java))
        store.put("plants",vm)
        try {
            runCurrent()
            val edited=vm.state.value.selected!!.copy(presentation="Bolsa B02",presentationId=2,watering="Revisar el sustrato",light="Sombra",price="125.50")
            vm.change(edited)
            vm.step(2);vm.step(3);vm.step(1)
            runCurrent()
            assertEquals(edited,vm.state.value.selected)
            assertEquals(edited,gateway.work)
            assertFalse(gateway.published)
        } finally { store.clear() }
    }

    @Test fun invalidPriceShowsFieldErrorWithoutCallingPublication() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS","MANAGE_PRICES","PUBLISH_CATALOGING"))
        val gateway=Gateway()
        val store=ViewModelStore()
        val vm=PlantViewModel(gateway,sessions,mock(Context::class.java))
        store.put("plants",vm)
        try {
            runCurrent()
            vm.change(vm.state.value.selected!!.copy(price="no es un precio"))
            vm.save(publish=true)
            runCurrent()
            assertEquals(3,vm.state.value.step)
            assertNotNull(vm.state.value.fieldErrors["price"])
            assertFalse(gateway.published)
            assertNotNull(vm.state.value.selected)
            assertFalse(vm.state.value.busy)
        } finally { store.clear() }
    }

    @Test fun cameraPermissionRefreshKeepsStepDraftAndPhotoTarget() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS","PUBLISH_CATALOGING"))
        val authorized=sessions.backend.value
        val gateway=Gateway()
        val store=ViewModelStore()
        val vm=PlantViewModel(gateway,sessions,mock(Context::class.java))
        store.put("plants",vm)
        try {
            runCurrent()
            val edited=vm.state.value.selected!!.copy(name="Foto de prueba",watering="Moderado")
            vm.change(edited);vm.step(2);runCurrent()
            val target=vm.photoTarget()
            sessions.beginBackendChange(authorized.copy(context=null,accessStatus=BackendAccessStatus.LOADING))
            runCurrent()
            assertFalse(vm.state.value.enabled)
            vm.change(edited.copy(name="No permitido"));vm.step(1);vm.save()
            assertEquals(edited,vm.state.value.selected)
            assertEquals(2,vm.state.value.step)
            sessions.beginBackendChange(authorized)
            runCurrent()
            assertTrue(vm.state.value.enabled)
            assertEquals(2,vm.state.value.step)
            assertEquals(edited,vm.state.value.selected)
            assertEquals(edited,gateway.work)
            assertEquals(target,vm.photoTarget())
        } finally { store.clear() }
    }

    @Test fun cameraResultWaitsForPermissionsAndSurvivesRefreshFailure() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS"))
        val authorized=sessions.backend.value
        val context=mock(Context::class.java)
        // Reaching the reader proves the returned URI was retained and accepted;
        // decoding a JPEG through FileProvider is covered by the device test.
        `when`(context.contentResolver).thenThrow(IllegalStateException("PHOTO_READER_REACHED"))
        val store=ViewModelStore()
        val vm=PlantViewModel(Gateway(),sessions,context)
        store.put("plants",vm)
        try {
            runCurrent();vm.step(2)
            val target=vm.photoTarget()
            sessions.beginBackendChange(authorized.copy(context=null,accessStatus=BackendAccessStatus.LOADING))
            runCurrent()
            vm.photo(mock(Uri::class.java),target)
            runCurrent()
            assertNull(vm.state.value.error)
            sessions.beginBackendChange(authorized.copy(context=null,accessStatus=BackendAccessStatus.ERROR))
            runCurrent()
            assertFalse(vm.state.value.enabled)
            sessions.beginBackendChange(authorized)
            withContext(Dispatchers.Default) {
                withTimeout(5000) { vm.state.first { !it.busy && it.error!=null } }
            }
            assertEquals("PHOTO_READER_REACHED",vm.state.value.error)
            assertEquals(2,vm.state.value.step)
            assertEquals(target,vm.photoTarget())
        } finally { store.clear() }
    }

    @Test fun changedBranchOrRevokedAccessInvalidatesCameraTarget() = runTest {
        for(change in listOf("branch","account","token","permission","logout")) {
            val sessions=SessionStore()
            activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS"))
            val authorized=sessions.backend.value
            val context=mock(Context::class.java)
            val store=ViewModelStore()
            val vm=PlantViewModel(Gateway(),sessions,context)
            store.put("plants",vm)
            try {
                runCurrent();vm.step(2)
                val target=vm.photoTarget()
                sessions.beginBackendChange(authorized.copy(context=null,accessStatus=BackendAccessStatus.LOADING))
                runCurrent()
                vm.photo(mock(Uri::class.java),target)
                when(change) {
                    "branch" -> activeBackend(sessions,branch=4,permissions=setOf("MANAGE_PRODUCTS"))
                    "account" -> activeBackend(sessions,actor=3,permissions=setOf("MANAGE_PRODUCTS"))
                    "token" -> sessions.beginBackendChange(authorized.copy(session=com.intutec.viveroapp.core.session.BackendSession("x".repeat(43),2,System.currentTimeMillis()+3600000)))
                    "permission" -> sessions.beginBackendChange(authorized.copy(context=authorized.context!!.copy(capabilities=emptySet())))
                    else -> sessions.clearBackend()
                }
                runCurrent()
                assertNotEquals(change,target,vm.photoTarget())
                assertEquals(change,1,vm.state.value.step)
                org.mockito.Mockito.verifyNoInteractions(context)
                assertNull(vm.state.value.error)
            } finally { store.clear() }
        }
    }

    @Test fun failedInitialLoadDoesNotEraseRememberedDraftOnRefresh() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS"))
        val authorized=sessions.backend.value
        val gateway=Gateway().apply{failList=true}
        val remembered=gateway.work
        val store=ViewModelStore()
        val vm=PlantViewModel(gateway,sessions,mock(Context::class.java))
        store.put("plants",vm)
        try {
            runCurrent()
            assertNull(vm.state.value.selected)
            assertNotNull(vm.state.value.error)
            sessions.beginBackendChange(authorized.copy(context=null,accessStatus=BackendAccessStatus.LOADING))
            runCurrent()
            gateway.failList=false
            sessions.beginBackendChange(authorized)
            runCurrent()
            assertEquals(remembered,gateway.work)
            assertEquals(remembered,vm.state.value.selected)
            assertNull(vm.state.value.error)
        } finally { store.clear() }
    }

    @Test fun photoCannotUseAnotherAccountBeforeSessionCollectorRuns() = runTest {
        val sessions=SessionStore()
        activeBackend(sessions,permissions=setOf("MANAGE_PRODUCTS"))
        val context=mock(Context::class.java)
        val store=ViewModelStore()
        val vm=PlantViewModel(Gateway(),sessions,context)
        store.put("plants",vm)
        try {
            runCurrent()
            val target=vm.photoTarget()
            activeBackend(sessions,actor=3,permissions=setOf("MANAGE_PRODUCTS"))
            vm.photo(mock(Uri::class.java),target)
            runCurrent()
            org.mockito.Mockito.verifyNoInteractions(context)
            assertNull(vm.state.value.error)
            assertNotEquals(target,vm.photoTarget())
        } finally { store.clear() }
    }
}
