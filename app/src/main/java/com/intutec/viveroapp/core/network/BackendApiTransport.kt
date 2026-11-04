package com.intutec.viveroapp.core.network

import com.intutec.viveroapp.BuildConfig

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.request
import io.ktor.http.HttpMethod
import io.ktor.client.request.header
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import java.net.URI
import javax.inject.Inject
import javax.inject.Named

internal fun backendApiOrigin(value: String, debug: Boolean): String {
    val uri = runCatching { URI(value) }.getOrNull()
    require(uri != null && !uri.host.isNullOrBlank() && uri.userInfo == null && uri.query == null && uri.fragment == null
        && uri.path in listOf("", "/") && !value.any { it.isWhitespace() }) { "Configura la URL pública del Backend API." }
    require(uri.scheme == "https" || (debug && uri.scheme == "http" && uri.host in setOf("localhost", "127.0.0.1", "10.0.2.2"))) {
        "Backend API requiere HTTPS; HTTP local solo se admite en debug."
    }
    return value.trimEnd('/')
}

data class BackendApiResponse(val status: Int, val body: String)

// Native commercial and inventory writes stay disabled until their flows are approved.
internal fun backendNativeRequestAllowed(path: String, method: HttpMethod, operationsEnabled: Boolean): Boolean =
    operationsEnabled || nativePlantRequest(path,method) || method == HttpMethod.Get || (method == HttpMethod.Post && path in setOf(
        "/api/v1/auth/login", "/api/v1/auth/password-reset", "/api/v1/auth/logout",
        "/api/v1/auth/change-password", "/api/v1/products/scan",
        "/api/v1/inventory/counts/result", "/api/v1/inventory/receptions/result",
    ))
internal fun nativePlantRequest(path:String,method:HttpMethod):Boolean =
    (path=="/api/v1/inventory/direct-counts" && method==HttpMethod.Post) ||
    (path=="/api/v1/plants/presentations" && method==HttpMethod.Post) ||
    (path=="/api/v1/plants/confirm" && method==HttpMethod.Post) ||
    (path=="/api/v1/cataloging" && method==HttpMethod.Post) ||
    (Regex("^/api/v1/cataloging/[1-9][0-9]*$").matches(path) && method==HttpMethod.Patch) ||
    (Regex("^/api/v1/cataloging/[1-9][0-9]*/publish$").matches(path) && method==HttpMethod.Post) ||
    (Regex("^/api/v1/cataloging/[1-9][0-9]*/photo$").matches(path) && method==HttpMethod.Put) ||
    (Regex("^/api/v1/products/[1-9][0-9]*$").matches(path) && method==HttpMethod.Patch) ||
    (Regex("^/api/v1/products/[1-9][0-9]*/catalog-photo$").matches(path) && method==HttpMethod.Put) ||
    (Regex("^/api/v1/products/[1-9][0-9]*/preparation/activate$").matches(path) && method==HttpMethod.Post)
interface BackendApiTransport {
    suspend fun plantDraftImage(draftId:Long,token:String,headers:Map<String,String>):ByteArray? = null
    suspend fun plantImage(imageId:Long,token:String):ByteArray? = null
    suspend fun plantRead(path:String,token:String,headers:Map<String,String>,query:Map<String,String>):BackendApiResponse = throw UnsupportedOperationException()
    suspend fun plantWrite(path:String,method:String,token:String,headers:Map<String,String>,body:ByteArray):BackendApiResponse = throw UnsupportedOperationException()
    suspend fun login(body: String): BackendApiResponse = throw UnsupportedOperationException()
    suspend fun passwordReset(body: String): BackendApiResponse = throw UnsupportedOperationException()
    suspend fun get(path: String, token: String): BackendApiResponse = throw UnsupportedOperationException()
    suspend fun get(path: String, token: String, query: Map<String, String>): BackendApiResponse =
        if (query.isEmpty()) get(path, token) else throw UnsupportedOperationException()
    suspend fun post(path: String, token: String, headers: Map<String, String>, body: String): BackendApiResponse
}
class KtorBackendApiTransport @Inject constructor(
    @param:Named("backendApi") private val client: HttpClient,
    @param:Named("backendApiOrigin") private val origin: String,
) : BackendApiTransport {
    override suspend fun plantDraftImage(draftId:Long,token:String,headers:Map<String,String>):ByteArray? {
        require(draftId>0 && Regex("^[A-Za-z0-9_-]{43}$").matches(token))
        val response=client.request("$origin/api/v1/cataloging/$draftId/photo") {
            method=HttpMethod.Get
            header("Authorization","Bearer $token")
            header("Cache-Control","no-store")
            headers.forEach { (name,value)->header(name,value) }
        }
        if(response.status.value!=200)return null
        return response.body<ByteArray>().takeIf { it.size in 1..5*1024*1024 }
    }
    override suspend fun plantImage(imageId:Long,token:String):ByteArray? {
        require(imageId>0 && Regex("^[A-Za-z0-9_-]{43}$").matches(token))
        val response=client.request("$origin/api/v1/images/$imageId") {
            url { parameters.append("status","all") }
            method=HttpMethod.Get
            header("Authorization","Bearer $token")
            header("Cache-Control","no-store")
        }
        if(response.status.value!=200)return null
        val bytes=response.body<ByteArray>()
        return bytes.takeIf{it.size in 1..1048576}
    }
    override suspend fun plantRead(path:String,token:String,headers:Map<String,String>,query:Map<String,String>):BackendApiResponse =
        execute(path,HttpMethod.Get,token,headers,null,query)
    override suspend fun plantWrite(path:String,method:String,token:String,headers:Map<String,String>,body:ByteArray):BackendApiResponse {
        require(nativePlantRequest(path,HttpMethod.parse(method)))
        return execute(path,HttpMethod.parse(method),token,headers,body)
    }
    override suspend fun login(body: String): BackendApiResponse = execute("/api/v1/auth/login", HttpMethod.Post, null, emptyMap(), body)
    override suspend fun passwordReset(body: String): BackendApiResponse = execute("/api/v1/auth/password-reset", HttpMethod.Post, null, emptyMap(), body)
    override suspend fun get(path: String, token: String): BackendApiResponse = execute(path, HttpMethod.Get, token, emptyMap(), null)
    override suspend fun get(path: String, token: String, query: Map<String, String>): BackendApiResponse =
        execute(path, HttpMethod.Get, token, emptyMap(), null, query)
    override suspend fun post(path: String, token: String, headers: Map<String, String>, body: String): BackendApiResponse =
        execute(path, HttpMethod.Post, token, headers, body)
    private suspend fun execute(path: String, method: HttpMethod, token: String?, headers: Map<String, String>, body: Any?, query: Map<String, String> = emptyMap()): BackendApiResponse {
        check(backendNativeRequestAllowed(path, method, BuildConfig.NATIVE_OPERATIONS_ENABLED)) {
            "Esta operación se realiza desde el portal Web autorizado."
        }
        require(Regex("^/api/v1/[a-z0-9/-]+$").matches(path) && !path.contains("//"))
        require(if (token == null) path in setOf("/api/v1/auth/login", "/api/v1/auth/password-reset") && method == HttpMethod.Post else Regex("^[A-Za-z0-9_-]{43}$").matches(token))
        val response = client.request(origin + path) {
            url { query.forEach { (name, value) -> parameters.append(name, value) } }
            this.method = method
            if (token != null) header("Authorization", "Bearer $token")
            if ("Content-Type" !in headers) header("Content-Type", "application/json")
            header("X-Vivero-Folio-Format", "short-v1")
            headers.forEach { (name, value) -> header(name, value) }
            header("Cache-Control", "no-store")
            if (body != null) setBody(body)
        }
        val text = response.bodyAsText()
        check(text.length <= 65536) { "Respuesta del Backend API demasiado grande." }
        return BackendApiResponse(response.status.value, text)
    }
}
