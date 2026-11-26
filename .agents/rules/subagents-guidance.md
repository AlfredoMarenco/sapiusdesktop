# Guía de Trabajo para Subagentes en Sapius Desktop

## Reglas Generales de Arquitectura
1. **Frontend**: React 19 + Tailwind CSS v4 en `src/renderer/`.
2. **Main / Preload**: Electron en `src/main/` y `src/preload/`.
3. **Comunicación**: Únicamente a través de la API expuesta en `window.sapiusAPI` mediante `contextBridge`.
4. **Multi-entorno**: Toda petición HTTP debe respetar la URL base activa configurada dinámicamente (`https://test.sapius.com.mx` o `https://sapius.com.mx`).
5. **No romper flujos de seguridad**: Las validaciones de dirección MAC y advertencias de strikes deben mantenerse funcionales sin omitir la autenticación del servidor.
