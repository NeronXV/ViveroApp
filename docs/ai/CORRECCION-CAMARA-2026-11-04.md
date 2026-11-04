# Registro de plantas: regreso de cámara

4 de noviembre de 2026, America/Mazatlan. Base local: `main`, HEAD
`58afeb24ed2d4b4aa6743216d62866fadc4849ee`, con modificaciones previas conservadas.

## Causa encontrada

`ViveroApp` consulta los permisos en `ON_START`, también al regresar de la cámara.
`BackendAuthRepository.refresh()` emite `LOADING` sin contexto y después `READY`.
`PlantViewModel` reiniciaba todo `PlantUiState` en cada emisión y aumentaba la
generación incluida en `photoTarget()`. Esto devolvía el asistente al paso 1 e
invalidaba la foto solicitada. Si el resultado llegaba durante la carga, `run()`
lo ignoraba por estar ocupado o deshabilitado. La galería usa el mismo importador;
su funcionamiento observado no descarta esta carrera de ciclo de vida.

El diagnóstico está sustentado por el código y pruebas del recorrido de estados.
No se capturó una toma fallida de la cámara Samsung antes de cambiar la app.

## Corrección acotada

- `PlantViewModel.kt`: conserva formulario, paso y destino de foto durante la
  verificación de la misma sesión; mantiene deshabilitadas las acciones hasta
  confirmar permisos. Retiene el resultado y lo importa al terminar la carga.
- Cuenta, token, sucursal o pérdida de acceso a Plantas invalidan la foto pendiente.
  Se verifica también el ámbito actual antes de consumirla, aunque el observador
  de sesión aún no haya procesado su última emisión.
- Una carga inicial fallida no permite sobrescribir con `null` el borrador
  persistido durante una consulta posterior.
- `PlantViewModelTest.kt`: cinco pruebas nuevas sobre retorno, espera/reintento,
  invalidación de acceso, carga fallida y cambio inmediato de cuenta.
- `PlantPhotoReturnTest.kt`: prueba nueva en dispositivo con JPEG sintético,
  FileProvider real, compresión/lectura Android y repositorio sólo en memoria.

No se cambiaron navegación, permisos globales, contrato API, esquema Room,
procesamiento JPEG ni servidor. Los cambios anteriores de fichas comerciales en
estos archivos se conservaron; no son parte de esta corrección.

## Validación nueva

- `testDebugUnitTest` dirigido: **34 pruebas aprobadas** — PlantViewModelTest 8,
  PlantRepositoryTest 12 y BackendAuthRepositoryTest 14; cero fallos u omitidas.
- `assembleDebug` y `assembleDebugAndroidTest`: aprobados.
- Samsung SM-A225M por USB: instalación mediante `adb install -r -t` de app y
  pruebas, sin desinstalar ni limpiar datos. Paquete principal
  `com.intutec.viveroapp`, versión 1.0.0, código 13, firma debug existente.
- Prueba instrumentada dirigida: **OK (1 test)**. Lee un JPEG de 80×120 por
  FileProvider, espera la verificación de permisos, conserva paso 2/nombre/destino,
  guarda la imagen y comprueba su decodificación. No abre cámara ni hace login,
  llamadas API, operaciones Room o publicaciones. Elimina sólo sus imágenes de ensayo.
- APK final instalado: `app/build/outputs/apk/debug/app-debug.apk`;
  SHA256 `dbf6bef4d884fa8d1996d223a2dd7dbb2a68d7cc2613a4b79b4b14e19b9994d7`.
- Registro local de instrumentación: `tmp/camera-return-fix/device-test-final.txt`.
  Resultados unitarios: `app/build/test-results/testDebugUnitTest/`.

## Aceptación y límites

Pedro confirmó después de probar la actualización: «ya jalo», y solicitó guardar
esta versión como punto estable en GitHub. Esto registra su aceptación del fallo
reportado. No implica pruebas adicionales de cancelar cámara, muerte completa
del proceso o subida a producción. La sesión sigue siendo sólo en memoria.

El punto de retorno se documenta en
[ANDROID-ESTABLE-2026-11-04.md](ANDROID-ESTABLE-2026-11-04.md).

Durante la corrección no se ejecutaron commit, push, despliegues de servidor,
migraciones ni cierre INTUTEC. La petición posterior autoriza commit, etiqueta y
push del checkpoint Android. La compilación quedó instalada únicamente en el
celular conectado; no se distribuyó al resto de dispositivos.
