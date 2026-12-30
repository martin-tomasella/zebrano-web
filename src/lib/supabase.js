import { createClient } from '@supabase/supabase-js'

// Toda escritura que falla avisa en pantalla (AvisoNoGuardado), aunque la página no revise el error.
// Las rpc quedan afuera: cada pantalla ya muestra su error.
const esEscritura = (url, m) => m !== 'GET' && m !== 'HEAD' && /\/rest\/v1\/(?!rpc\/)|\/storage\/v1\/object\/(?!sign|list|info)/.test(url)
const noGuardado = motivo => window.dispatchEvent(new CustomEvent('z-no-guardado', { detail: motivo }))
async function fetchConAviso(input, init = {}) {
  const url = typeof input === 'string' ? input : input.url || String(input)
  const escribe = esEscritura(url, (init.method || 'GET').toUpperCase())
  try {
    const r = await fetch(input, init)
    if (escribe && !r.ok) noGuardado(await r.clone().json().then(d => d.message || d.error).catch(() => '') || `error ${r.status}`)
    return r
  } catch (e) {
    if (escribe && e.name !== 'AbortError') noGuardado('sin conexión')
    throw e
  }
}

export const supabase = createClient(
  process.env.REACT_APP_SUPABASE_URL,
  process.env.REACT_APP_SUPABASE_ANON_KEY,
  { global: { fetch: fetchConAviso } }
)

export const N8N_COTIZADOR = process.env.REACT_APP_N8N_COTIZADOR
export const N8N_LEADER    = process.env.REACT_APP_N8N_LEADER
