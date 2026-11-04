# Punto de retorno Android — 4 de noviembre de 2026

Etiqueta: **`android-stable-1.0.0-2026-11-04`**.
Repositorio: https://github.com/NeronXV/ViveroApp

Pedro confirmó que la cámara funciona con la actualización y pidió conservar
esta versión estable. El checkpoint incluye todo el código Android de la
compilación aceptada: versión 1.0.0/código 13, fichas comerciales, recuperación
presencial de acceso y corrección del retorno de cámara. Incluye sus pruebas.
Las mejoras anteriores se conservan como trabajo preexistente; no se atribuyen
a la corrección de cámara.

## Evidencia

- APK instalado y aceptado: SHA256
  `dbf6bef4d884fa8d1996d223a2dd7dbb2a68d7cc2613a4b79b4b14e19b9994d7`.
- `assembleDebug` y `assembleDebugAndroidTest` aprobados durante la corrección.
- Prueba instrumentada de JPEG/FileProvider en Samsung: 1 aprobada.
- Antes del checkpoint: `testDebugUnitTest`, 406 casos en 69 clases,
  **404 aprobados, 2 omitidos, cero fallos o errores**.
  Los omitidos requieren un entorno local sintético de integración y una copia
  opcional del catálogo público, respectivamente; no se iniciaron esos entornos.
- La aceptación del disparador real procede de Pedro. Detalles técnicos en
  [CORRECCION-CAMARA-2026-11-04.md](CORRECCION-CAMARA-2026-11-04.md).

## Recuperar el código sin perder trabajo posterior

Consultar primero cambios locales y el estado de la etiqueta remota. Para
obtener una copia independiente, usar una carpeta nueva que no exista:

```powershell
git clone --branch android-stable-1.0.0-2026-11-04 --single-branch https://github.com/NeronXV/ViveroApp.git ViveroApp-estable-2026-11-04
```

La copia abre la etiqueta sin una rama de desarrollo activa. Si se necesita
modificarla, crear una rama nueva desde ella. No restablecer ni limpiar el
directorio de trabajo actual para recuperar esta versión.

Restaurar por separado la configuración local de Android SDK y los orígenes API
y Web en `local.properties`, usando el backend oficial compatible. Conservar
privadamente el almacén de firma original: el código fuente no contiene claves,
credenciales ni archivos privados. Compilar `assembleDebug` con el entorno
Android compatible y comprobar el certificado antes de instalar.

Para volver en un celular que tenga una versión posterior, preparar una
actualización compatible desde este código, con el mismo paquete y certificado
y un versionCode superior al instalado. Revisar antes compatibilidad de Room y
del backend. No desinstalar ni borrar datos para forzar una vuelta atrás.

## Alcance del respaldo

La etiqueta conserva **fuentes y pruebas de Android**, no una copia de los datos
del vivero, del celular, ni un APK adjunto a GitHub. El APK aceptado permanece
localmente en `app/build/outputs/apk/debug/app-debug.apk` y puede sobrescribirse al
compilar; su hash anterior identifica el artefacto probado.

Los cambios pendientes de backend, SQL, Docker, configuración del IDE y otras
entregas documentales quedan fuera de este commit. El Android guardado depende
del backend oficial que ya consume; no usar el backend de esta etiqueta como una
restauración integral del servidor. Esta operación no despliega ni revierte
servidor, Web, base de datos o migraciones.
