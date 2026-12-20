// oficina-chat.js — trabajador de la conversación de la Oficina de Zebrano (orden #20 de Zebrano, 20/12/2026).
// Va en alfred-core (al lado de mando.js). Cada 15 s lee lo pendiente en agente-zebrano (GET /alfred/mensajes?contexto=1),
// le pasa a Claude el contexto que arma Zebrano (rol, memoria, lo hecho, lo pendiente, la charla) por el mismo ejecutor que usa
// Alfred (/pensar, plan Max, sin costo aparte) y devuelve la salida por POST /alfred/responder. Si algo falla lo informa como
// error ("no pude responder" en pantalla): nunca inventa una respuesta. Después de los mensajes, un repaso diario por vuelta.
// Env (ya existen en alfred-core salvo AGENTE_ZEBRANO_URL): AGENTE_ZEBRANO_URL = https://xsciujuvkbubnhhnpcix.supabase.co/functions/v1/agente-zebrano,
// AGENTE_ZEBRANO_KEY (la x-alfred-key de Zebrano), EJECUTOR_URL, EJECUTOR_KEY.

// /pensar en modo "decidir" recibe el texto tal cual (detrás de una línea fija que presenta a Alfred): por eso se aclara quién habla.
const PREFIJO = 'Este pedido no es para Alfred: viene de la Oficina de Zebrano y respondés como el agente que se describe abajo, con su voz.\n\n';

// El último objeto JSON del texto (igual que en el ejecutor).
export const ultimoJSON = (t) => {
  const s = String(t || ''), fin = s.lastIndexOf('}');
  for (let i = s.lastIndexOf('{', fin); i >= 0; i = i ? s.lastIndexOf('{', i - 1) : -1) { try { return JSON.parse(s.slice(i, fin + 1)); } catch {} }
  return null;
};

export function io(env = process.env) {
  const agente = (ruta, init = {}) => fetch(env.AGENTE_ZEBRANO_URL + ruta, { ...init, headers: { 'Content-Type': 'application/json', 'x-alfred-key': env.AGENTE_ZEBRANO_KEY || '' }, signal: AbortSignal.timeout(30000) })
    .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; });
  return {
    leer: () => agente('/alfred/mensajes?contexto=1'),
    responder: (b) => agente('/alfred/responder', { method: 'POST', body: JSON.stringify(b) }),
    pensar: async (prompt) => {
      const r = await fetch(env.EJECUTOR_URL + '/pensar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ejecutor-key': env.EJECUTOR_KEY || '' },
        body: JSON.stringify({ modo: 'decidir', mensaje: PREFIJO + prompt }), signal: AbortSignal.timeout(200000) });
      const j = await r.json().catch(() => ({}));
      if (!j.respuesta) throw new Error('el ejecutor no respondió' + (j.error ? ': ' + String(j.error).slice(0, 120) : ' (HTTP ' + r.status + ')'));
      return j.respuesta;
    },
  };
}

// Una vuelta: todas las charlas pendientes y, si queda, un repaso diario.
export async function atender({ leer, pensar, responder }) {
  const { mensajes = [], repasos = [] } = await leer();
  const hecho = { respondidos: 0, fallos: 0, repasos: 0 };
  for (const m of mensajes) {
    try {
      const salida = ultimoJSON(await pensar(m.prompt));
      if (!salida || typeof salida.respuesta !== 'string' || !salida.respuesta.trim()) throw new Error('Claude no devolvió una respuesta válida');
      await responder({ mensaje_id: m.id, salida });
      hecho.respondidos++;
    } catch (e) {
      hecho.fallos++;
      await responder({ mensaje_id: m.id, error: e.message }).catch(() => {});
    }
  }
  const r = repasos[0];
  if (r) {
    try {
      const salida = ultimoJSON(await pensar(r.prompt));
      if (!salida) throw new Error('Claude no devolvió el repaso');
      await responder({ repaso: r.agente, salida });
    } catch (e) { await responder({ repaso: r.agente, error: e.message }).catch(() => {}); }
    hecho.repasos++;
  }
  return hecho;
}

export function iniciarOficinaChat(env = process.env) {
  if (!env.AGENTE_ZEBRANO_URL || !env.AGENTE_ZEBRANO_KEY || !env.EJECUTOR_URL || !env.EJECUTOR_KEY) return console.log('[oficina-chat] apagado: faltan AGENTE_ZEBRANO_URL/KEY o EJECUTOR_URL/KEY');
  const conexion = io(env);
  let corriendo = false;
  setInterval(async () => {
    if (corriendo) return;
    corriendo = true;
    try { const h = await atender(conexion); if (h.respondidos || h.fallos || h.repasos) console.log('[oficina-chat]', JSON.stringify(h)); }
    catch (e) { console.log('[oficina-chat]', e.message); }
    finally { corriendo = false; }
  }, 15000);
}
