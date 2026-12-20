# Oficina · conversación real con los agentes (orden #20)

## Cómo funciona

1. En /oficina, Martín (o cualquier empleado) le escribe a un agente → `oficina_mensaje()` lo guarda en `agente_mensajes` (estado `pendiente`) con su usuario.
2. **Trabajador** (`docs/alfred-core/oficina-chat.js`, corre dentro de alfred-core) cada 15 s:
   - `GET agente-zebrano/alfred/mensajes?contexto=1` (x-alfred-key de Zebrano). Devuelve el último pendiente de cada charla con su `prompt`
     ya armado por `oficina_chat_contexto()`: rol del agente, lo que aprendió (`agente_memoria` vigente), lo que hizo en 7 días, lo que tiene
     para aprobar y los últimos 20 mensajes de la charla. También devuelve `repasos` (los del día, desde las 7 AR). Cada lectura deja un latido.
   - Le pasa el prompt al **mismo ejecutor de Claude que usa Alfred** (`EJECUTOR_URL/pensar`, modo `decidir`: plan Max, sin costo aparte).
   - `POST agente-zebrano/alfred/responder` con `{ mensaje_id, salida: { respuesta, guardar, propuestas } }`, o `{ mensaje_id, error }` si falló.
     Repaso: `{ repaso: "<agente>", salida | error }`.
3. `oficina_chat_responder()` guarda la respuesta (`via = 'claude'`), lo aprendido y las propuestas, y deja todo en `agentes_actividad` con el usuario.
   - Lo enseñado por admin/gestión/ventas queda vigente en `agente_memoria`. Lo de otros roles pasa a Pendiente como propuesta.
   - Las propuestas del agente (`tipo = 'mejora_agente'`) aparecen en Pendiente con Aprobar/Descartar (mismo `/oficina/resolver`). Aprobarla
     solo la pasa a `agente_memoria` (trigger `propuesta_memoria_au`): no envía nada a nadie ni toca precios.
4. La pantalla se entera por Realtime (más un sondeo de 10 s mientras espera). "Escribiendo…" solo si hubo latido en los últimos 2 minutos;
   si no, "pendiente de respuesta"; si el trabajador informó un error, "No pude responder (motivo)". Nunca se muestra una respuesta que no llegó.
5. Repaso diario: desde las 7 (AR), una vez por día y por agente. Sin actividad ni correcciones el día anterior se registra sin llamar a Claude;
   con actividad, Claude deja 1 o 2 aprendizajes o propuestas. Queda en `agentes_actividad` (`ref_tipo = 'repaso'`) y se ve en Hecho.
6. Alfred lee todo con `GET agente-zebrano/alfred/memoria` (memoria + últimos 100 mensajes, con usuario y hora).

## Para activarlo (lo que falta, en alfred-core)

Cambio mínimo: `docs/alfred-core/oficina-chat.patch` (agrega `oficina-chat.js` y 2 líneas en `index.js`). Desde el repo alfred-core:

```bash
git apply /ruta/a/zebrano-web/docs/alfred-core/oficina-chat.patch && node --check index.js
```

Variables en EasyPanel → servicio `alfred-core` → Entorno (las carga Martín):

- `AGENTE_ZEBRANO_URL` = `https://xsciujuvkbubnhhnpcix.supabase.co/functions/v1/agente-zebrano` (si ya existe con ese valor, no tocar)
- `AGENTE_ZEBRANO_KEY` = la x-alfred-key de Zebrano (ya la usa Alfred para hablar con el agente)
- `EJECUTOR_URL` y `EJECUTOR_KEY`: ya existen (los usa mando.js)

Después, desplegar alfred-core (webhook de EasyPanel). En el log tiene que aparecer `[oficina-chat] {...}` cuando conteste;
si falta una variable, `[oficina-chat] apagado: ...`. El ejecutor no necesita cambios.

Prueba sin red del trabajador: `node docs/alfred-core/oficina-chat.check.mjs`.
