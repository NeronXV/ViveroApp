# HANDOFF — Punto estable Android aceptado

4 de noviembre de 2026, America/Mazatlan. Pedro confirmó que la cámara ya funciona y pidió subir esta versión a GitHub como punto de retorno.

- Base previa: `main`, `58afeb24ed2d4b4aa6743216d62866fadc4849ee`. Checkpoint Android identificado por la etiqueta `android-stable-1.0.0-2026-11-04`; consultar el commit resuelto por esa etiqueta, no deducirlo de este documento.
- Alcance del commit: todos los cambios de `app/` que forman la compilación aceptada, incluidos los preexistentes de fichas y recuperación de acceso, más esta continuidad, la nota de cámara y la guía de retorno. Backend/SQL/Docker/IDE y documentación ajena permanecen como cambios locales previos sin incluir.
- Corrección de cámara: conserva paso, borrador y destino durante la verificación de permisos de la misma sesión; espera el resultado y mantiene los límites entre cuenta, token, sucursal y acceso. [Diagnóstico y evidencia](CORRECCION-CAMARA-2026-11-04.md).
- Aceptación física: Pedro confirmó «ya jalo» tras probar la actualización. No se atribuyen pruebas adicionales de cancelación, muerte del proceso o subida productiva a esa confirmación.
- Validación para este checkpoint: suite unitaria completa `testDebugUnitTest`, 406 casos, 404 aprobados y 2 omitidos, cero fallos/errores. Evidencia de la corrección en esta misma conversación: compilación debug y de pruebas aprobadas, prueba física sintética FileProvider/JPEG `OK (1 test)`.
- Artefacto aceptado: Android 1.0.0/código 13, paquete `com.intutec.viveroapp`, firma debug existente; SHA256 `dbf6bef4d884fa8d1996d223a2dd7dbb2a68d7cc2613a4b79b4b14e19b9994d7`. Instalado por actualización sin desinstalar/limpiar datos. APK local en `app/build/outputs/apk/debug/app-debug.apk`; no adjunto a GitHub.
- [Guía de retorno](ANDROID-ESTABLE-2026-11-04.md): recuperar fuentes en copia separada y conservar firma/configuración privadas. La etiqueta Android no es respaldo de datos ni del backend actual; no desplegar el backend histórico de esa etiqueta como rollback integral.
- Autorización de esta tarea: commit, etiqueta y push del checkpoint Android a `NeronXV/ViveroApp`. Sin force-push, despliegue, migraciones, restauraciones ni cierre INTUTEC. No extender esos permisos a futuras publicaciones.

Siguiente acción al retomar: comprobar Git local y que la etiqueta remota resuelva al checkpoint publicado. Conservar esa etiqueta; continuar cambios posteriores en nuevos commits. Si Pedro pide volver a esta versión, seguir la guía sin borrar trabajo ni datos y verificar compatibilidad con backend y esquema instalados.
