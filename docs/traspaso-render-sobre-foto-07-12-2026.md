# Traspaso: render sobre la foto del lugar (07/12/2026)

Martín lo pidió por error en la sesión de Alfred. Desde acá sigue la sesión de Zebrano.

## Qué pidió Martín
1. Cuando manda **fotos del lugar**, el render se tiene que hacer **sobre esa foto**: misma cámara, paredes, puerta y ventana, sin espejar, con los módulos en el orden de izquierda a derecha que él describe. Si no hay foto, sigue el render generado como hasta ahora.
   - Caso real: cocina del 07/12, sesión `42ac9082-2d08-4202-ad32-b75a0348d010`, con 3 fotos (Pared 1, 2 y 3). Salía al revés y en espejo.
2. **Una foto por pared = un render por pared.**
3. **Nada creativo.** Fiel a su detalle: no agregar ni sacar muebles, artefactos ni decoración.
4. **Costo cero.**
5. Además, una **superposición técnica exacta (sin IA)**: los módulos dibujados en perspectiva sobre cada foto. Martín pidió las dos cosas.

## Causa del problema
- El render nunca usaba la foto: generaba la imagen desde texto, o desde la captura del 3D que manda Nuevo trabajo.
- OpenAI no tiene saldo ("no credits remaining") y Gemini image tiene cupo gratis 0. Todo caía en Pollinations `image.pollinations.ai`, que hoy solo tiene el modelo `sana`, solo texto.
- La edición sobre imagen gratis está en `gen.pollinations.ai` (modelos `kontext` y `klein`, cobrados en "pollen" del tier gratis) y **pide clave**.

## Qué está hecho (todo en `main`)
- **`7d1c0e9`, `6220f1a` (cotizador v80 / v80.1)** en `supabase/functions/zebrano-cotizador/index.ts`:
  - `PROMPT_LUGAR`: prompt estricto (no espejar, no inventar).
  - `pollinationsEdit()`: `gen.pollinations.ai/image/{prompt}?model=kontext|klein&image=URL`, con `Authorization: Bearer POLLINATIONS_API_KEY`. Los modelos se configuran en `COTIZADOR_EDIT_MODELS`; por defecto `kontext,klein`.
  - `renderFoto(..., urlBase)` intenta primero la edición sobre la imagen. Después usa OpenAI edits y, como último recurso, los proveedores de texto.
  - El lector (`leerPlano`) devuelve `fotos_lugar: [bool por imagen]`. `accion: "leer"` guarda en `cotizacion_sesiones.contexto_extra.fotos_lugar` las URLs que son fotos reales (no planos).
  - `accion: "render"`:
    - Con fotos: un render por pared, en paralelo. Foto *i* = pared *i* (orden de `modulos[].pared`), con `promptBase()` limitado a los módulos de esa pared.
    - Con `cambio`: edita cada render previo.
    - Sin fotos: como antes (3D o texto).
    - Guarda `cotizacion_diseno.render_urls` (jsonb, columna nueva por migración `cotizacion_diseno_render_urls`) y `render_fotorrealista_url` = el primero.
    - Responde `render_urls`.
  - Las rutas del chat (`aprobar_svg` y etapa render) usan la primera foto del lugar.
- **`6220f1a`:** `src/pages/NuevoTrabajo.jsx` muestra un render por pared ("Pared 1", "Pared 2"…).
- **`541669b`:** `src/components/SuperposicionFoto.jsx`, en el paso Render de Nuevo trabajo.
  - Martín toca 4 puntos por foto: abajo-izquierda, abajo-derecha, arriba-derecha, arriba-izquierda del mueble.
  - Una homografía dibuja los módulos con la misma ubicación que `generarSVG`.
  - Los puntos se guardan en `contexto_extra.superposicion[url]`.
  - `homografia` y `layoutPared` fueron verificadas con asserts.
- **Datos:** en la sesión `42ac9082…` se cargó a mano `contexto_extra.fotos_lugar` con sus 3 fotos, para probar.

## Qué falta (en este orden)
1. **Martín crea la clave gratis** en enter.pollinations.ai/keys (login con GitHub) y la carga en Supabase Zebrano → Edge Functions → Secrets como `POLLINATIONS_API_KEY`.
2. **Probar `kontext` con una foto** antes de publicar. Desde SQL sirve `net.http_get(...)` con el header `Authorization`. Revisar que respete la foto y no espeje; si `kontext` falla, probar `klein`.
3. **Publicar `zebrano-cotizador`** (hoy está en v78, sin v80). Archivos: `index.ts`, `llm.ts`, `despiece.ts`, `enderezar.ts`, `guard.ts`, con `verify_jwt: false`. Mientras no se publique, el leer nuevo no marca `fotos_lugar` y el render sigue sin usar la foto.
4. **Probar de punta a punta** con `/cotizador/nuevo?sesion=42ac9082-2d08-4202-ad32-b75a0348d010`: aprobar diseño → 3 renders + superposición. Mostrarle el resultado a Martín.
5. **Pendiente opcional:**
   - La superposición dibuja los cajones como franjas iguales; el diseño no guarda la altura de cada cajón (14/30/30 cm en esta cocina).
   - `Cotizador.jsx` (chat) todavía muestra un solo render.
   - El PDF del presupuesto usa solo `render_fotorrealista_url`.

## Supuestos declarados
- Si hay más fotos que paredes, las fotos sobrantes no generan render.
- Si hay una sola foto, va con todos los módulos.
- Si todos los proveedores de edición fallan, cae al render por texto, como antes, y en `avisos` dice por qué.
