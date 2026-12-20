import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { authFetch as fetch } from '../lib/authFetch'
import { Layout, Topbar, PageContent } from '../components/Layout'
import { AREAS, COLOR_ESTADO, ETAPAS } from '../lib/oficina'
import OficinaPlano from '../components/OficinaPlano'

// Oficina virtual (14/11/2026): el equipo de agentes de Zebrano trabajando, con su bandeja.
// Lo que se aprueba acá se ejecuta igual que si se aprobara en Alfred, y Alfred queda avisado.
// Escritorio: indicadores + planta de la oficina (SVG animado) con las decisiones al lado + tablero por etapas. Celular: la planta se desplaza de costado.
// Centro de supervisión (20/12/2026): barra de equipo que filtra la escena y panel por agente (Chat, Hecho, Pendiente).
// El chat escribe en agente_mensajes por la RPC oficina_mensaje (queda en agentes_actividad con el usuario); hoy no hay canal de
// respuesta automática: el mensaje queda en cola y Alfred lo lee y contesta por agente-zebrano (/alfred/mensajes y /alfred/responder).
const FN_OFICINA = `${process.env.REACT_APP_SUPABASE_URL}/functions/v1/agente-zebrano/oficina/resolver`
const ESTADO_TXT = { trabajando: 'Trabajando', esperando: 'Esperando tu aprobación', trabado: 'Trabado', libre: 'Sin tareas' }
const hace = iso => { if (!iso) return ''; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d` }
const money = n => '$' + Math.round(n || 0).toLocaleString('es-AR')
const titulo = { fontSize: 12, fontWeight: 700, color: 'var(--z-text-3)', textTransform: 'uppercase', letterSpacing: '.06em' }

function useAncho() {
  const [w, setW] = useState(window.innerWidth)
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  return w
}

export default function Oficina() {
  const [datos, setDatos] = useState(null), [error, setError] = useState('')
  const [actividad, setActividad] = useState([])
  const [vista, setVista] = useState(''), [seguir, setSeguir] = useState('')
  const [sel, setSel] = useState(null), [filtro, setFiltro] = useState('')
  const { user } = useAuth()
  const ancho = useAncho(), movil = ancho < 900
  const ultimo = useRef('')

  const cargar = useCallback(async () => {
    const [{ data, error }, { data: act }] = await Promise.all([
      supabase.rpc('oficina_estado'),
      supabase.from('agentes_actividad').select('id,agente,estado,tarea,hacia,ref_tipo,usuario,created_at').gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(80),
    ])
    // Solo se actualiza la escena si cambió el estado (un mensaje o un evento sin cambios no la vuelve a dibujar)
    if (error) setError(error.message); else { const j = JSON.stringify(data); if (j !== ultimo.current) { ultimo.current = j; setDatos(data) } setError('') }
    setActividad(act || [])
  }, [])
  useEffect(() => {
    cargar()
    const t = setInterval(cargar, 30000)
    const ch = supabase.channel('oficina')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'agentes_actividad' }, cargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agente_propuestas' }, cargar)
      .subscribe()
    return () => { clearInterval(t); supabase.removeChannel(ch) }
  }, [cargar])

  const agentes = datos?.agentes || []
  const agente = agentes.find(a => a.slug === sel)
  const tb = datos?.tablero || {}
  const alto3d = Math.max(420, Math.min(600, window.innerHeight - 300))
  const resaltar = useMemo(() => filtro ? new Set((datos?.agentes || []).filter(a => a.estado === filtro).map(a => a.slug)) : null, [datos, filtro])
  const cerrarPanel = useCallback(() => setSel(null), [])

  return (
    <Layout>
      <Topbar title="Oficina" subtitle="El equipo de agentes de Zebrano: qué hace cada uno y qué espera tu decisión" actions={!movil &&
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select style={{ width: 'auto' }} value={vista} onChange={e => { setVista(e.target.value); setSeguir('') }} aria-label="Cámara">
            <option value="">Plano general</option>
            {Object.entries(AREAS).map(([k, a]) => <option key={k} value={k}>{a.label.charAt(0) + a.label.slice(1).toLowerCase()}</option>)}
          </select>
          <select style={{ width: 'auto' }} value={seguir} onChange={e => setSeguir(e.target.value)} aria-label="Seguir a un agente">
            <option value="">Seguir a…</option>
            {agentes.map(a => <option key={a.slug} value={a.slug}>{a.nombre}</option>)}
          </select>
        </div>
      } />
      <PageContent>
      {error && <div className="z-glass" style={{ padding: 12, color: 'var(--z-error)', marginBottom: 12 }}>No pude cargar la oficina: {error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 14 }}>
        <Kpi label="Por aprobar" valor={tb.por_aprobar} color="var(--z-warning)" />
        <Kpi label="Consultas · 7 d" valor={tb.consultas_7d} />
        <Kpi label="Cotizaciones · 7 d" valor={tb.cotizaciones_7d} nota={tb.monto_7d ? money(tb.monto_7d) : ''} />
        <Kpi label="Aprobadas · 30 d" valor={tb.aprobadas_30d} />
        <Kpi label="Aprendidos" valor={(tb.conocimiento || 0) + (tb.aprendizajes || 0)} color="var(--z-primary)" />
      </div>

      <BarraEquipo agentes={agentes} filtro={filtro} onFiltro={setFiltro} />

      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: movil ? 'wrap' : 'nowrap' }}>
        <div style={{ flex: movil ? '1 1 100%' : '1 1 auto', minWidth: 0 }}>
          <OficinaPlano datos={datos} vista={vista} seguir={seguir} onSelect={setSel} alto={movil ? undefined : alto3d} resaltar={resaltar} elegido={sel} />
          <Leyenda />
        </div>
        <div style={{ flex: movil ? '1 1 100%' : '0 0 360px', minWidth: 0 }}>
          <Decisiones agentes={agentes} actividad={actividad} onSel={setSel} alto={movil ? undefined : alto3d} />
        </div>
      </div>

      {movil && <div style={{ marginTop: 16 }}>
        <div style={{ ...titulo, marginBottom: 8 }}>Equipo</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {agentes.map(a => <TarjetaAgente key={a.slug} a={a} activo={sel === a.slug} onClick={() => setSel(a.slug)} />)}
        </div>
      </div>}

      <Etapas agentes={agentes} actividad={actividad} onSel={setSel} />
      {agente && <PanelAgente key={agente.slug} a={agente} movil={movil} usuario={user?.id} ultimaAct={actividad.find(x => x.agente === agente.slug)?.id} onCerrar={cerrarPanel} onCambio={cargar} />}
      </PageContent>
    </Layout>
  )
}

function Kpi({ label, valor, nota, color }) {
  return <div className="z-glass" style={{ borderRadius: 12, padding: '10px 14px', display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
    <span style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: color || 'var(--z-text)' }}>{valor ?? '—'}</span>
    <span style={{ fontSize: 12.5, color: 'var(--z-text-2)' }}>{label}{nota && <> · {nota}</>}</span>
  </div>
}

function Avatar({ a, tam = 34 }) {
  return <span style={{ flexShrink: 0, width: tam, height: tam, borderRadius: tam / 2, background: a.color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: tam * 0.42, boxShadow: `0 0 0 2px var(--z-card), 0 0 0 4px ${COLOR_ESTADO[a.estado]}` }}>{a.nombre[0]}</span>
}

// Lo que hoy depende de Martín: bandejas con pendientes y agentes trabados. Abajo, lo último que pasó.
function Decisiones({ agentes, actividad, onSel, alto }) {
  const temas = [...agentes.filter(a => a.pendientes > 0).sort((x, y) => y.pendientes - x.pendientes), ...agentes.filter(a => a.estado === 'trabado' && !a.pendientes)]
  return <div className="z-glass" style={{ borderRadius: 16, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, height: alto, boxSizing: 'border-box', overflow: 'hidden' }}>
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
      <strong style={{ fontSize: 15.5 }}>Necesita tu decisión</strong>
      <span style={{ fontSize: 12.5, color: 'var(--z-text-3)' }}>{temas.length ? `${temas.length} tema${temas.length > 1 ? 's' : ''}` : ''}</span>
    </div>
    {temas.length === 0 && <div style={{ fontSize: 13, color: 'var(--z-text-3)' }}>Nada espera tu decisión.</div>}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', flexShrink: 1, minHeight: 0 }}>
      {temas.map(a => {
        const trabado = a.estado === 'trabado' && !a.pendientes
        return <button key={a.slug} onClick={() => onSel(a.slug)} style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', borderRadius: 12, background: 'var(--z-card)', border: `1px solid ${trabado ? 'rgb(229 72 77 / .45)' : 'rgb(242 176 30 / .45)'}` }}>
          <Avatar a={a} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 650, fontSize: 14 }}>{trabado ? `${a.nombre} está trabado` : `${a.pendientes} por aprobar · ${a.nombre}`}</span>
            <span style={{ display: 'block', fontSize: 12.5, color: 'var(--z-text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{trabado ? a.bloqueo : a.ultima?.tarea || a.puesto}</span>
          </span>
          <span className="btn btn-ghost btn-sm" aria-hidden="true">{trabado ? 'Ver' : 'Revisar'}</span>
        </button>
      })}
    </div>
    <div style={{ ...titulo, marginTop: 6 }}>En vivo</div>
    <div style={{ display: 'flex', flexDirection: 'column', overflowY: 'auto', minHeight: 60, flex: 1 }}>
      {actividad.length === 0 && <div style={{ fontSize: 13, color: 'var(--z-text-3)' }}>Sin movimiento esta semana.</div>}
      {actividad.slice(0, 12).map((x, i) => {
        const de = agentes.find(a => a.slug === x.agente), hacia = agentes.find(a => a.slug === x.hacia)
        const directo = x.ref_tipo === 'mensaje' || (x.ref_tipo === 'propuesta' && x.usuario)
        return <div key={x.id ?? i} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--z-border)', fontSize: 13 }}>
          <span>{directo && <span className="badge badge-primary" style={{ marginRight: 6, fontSize: 10.5 }}>{x.ref_tipo === 'mensaje' ? 'Chat' : 'Directo'}</span>}<strong style={{ color: de?.color }}>{de?.nombre || x.agente}{hacia && <> → {hacia.nombre}</>}</strong> <span style={{ color: 'var(--z-text-2)' }}>{x.tarea}</span></span>
          <span style={{ color: 'var(--z-text-3)', whiteSpace: 'nowrap', fontSize: 12 }}>{hace(x.created_at)}</span>
        </div>
      })}
    </div>
  </div>
}

// Tablero "del contacto al taller": una columna por etapa, con su agente, lo pendiente y lo que hizo en la semana.
function Etapas({ agentes, actividad, onSel }) {
  const jefe = agentes.find(a => !ETAPAS.some(e => e.agentes.includes(a.slug)))
  return <section style={{ marginTop: 18 }} aria-label="Del contacto al taller">
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
      <strong style={{ fontSize: 16 }}>Del contacto al taller</strong>
      {jefe && <button onClick={() => onSel(jefe.slug)} className="btn btn-quiet btn-sm" style={{ fontSize: 12.5 }}>{jefe.nombre} coordina · {jefe.ultima?.tarea || jefe.puesto}{jefe.ultima?.at ? ` · ${hace(jefe.ultima.at)}` : ''}</button>}
    </div>
    <div style={{ overflowX: 'auto', paddingBottom: 6 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${ETAPAS.length}, minmax(210px, 1fr))`, gap: 10, minWidth: ETAPAS.length * 220 }}>
        {ETAPAS.map((e, n) => {
          const suyos = e.agentes.map(s => agentes.find(a => a.slug === s)).filter(Boolean)
          const hechos = actividad.filter(x => e.agentes.includes(x.agente)).slice(0, 4)
          return <div key={e.k} style={{ background: 'var(--z-bg-2)', border: '1px solid var(--z-border)', borderRadius: 14, padding: 10, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 220 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 22, height: 22, borderRadius: 6, background: 'var(--z-primary)', color: '#fff', fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center' }}>{n + 1}</span>
              <strong style={{ fontSize: 14.5 }}>{e.nombre}</strong>
            </div>
            {suyos.map(a => <button key={a.slug} onClick={() => onSel(a.slug)} style={{ font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 9px', borderRadius: 10, border: '1px solid var(--z-border)', background: 'var(--z-card)' }}>
              <Avatar a={a} tam={28} />
              <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontWeight: 650, fontSize: 13.5 }}>{a.nombre}</span><span style={{ display: 'block', fontSize: 11.5, color: 'var(--z-text-2)' }}>{ESTADO_TXT[a.estado]}</span></span>
            </button>)}
            {suyos.filter(a => a.pendientes > 0).map(a => <Tarjeta key={'p' + a.slug} tag="Por aprobar" tono="warning" texto={`${a.pendientes} propuesta${a.pendientes > 1 ? 's' : ''} de ${a.nombre}`} accion="Revisar" onClick={() => onSel(a.slug)} />)}
            {suyos.filter(a => a.estado === 'trabado').map(a => <Tarjeta key={'t' + a.slug} tag="Trabado" tono="error" texto={a.bloqueo || `${a.nombre} no puede seguir`} accion="Ver" onClick={() => onSel(a.slug)} />)}
            {hechos.map((x, i) => {
              const hacia = agentes.find(a => a.slug === x.hacia)
              return <Tarjeta key={i} tag={hacia ? `Pase a ${hacia.nombre}` : x.estado === 'trabajando' ? 'En curso' : 'Hecho'} tono={hacia ? 'primary' : x.estado === 'trabajando' ? 'success' : ''} texto={x.tarea} meta={hace(x.created_at)} />
            })}
            {hechos.length === 0 && !suyos.some(a => a.pendientes > 0 || a.estado === 'trabado') && <div style={{ fontSize: 12.5, color: 'var(--z-text-3)', textAlign: 'center', padding: 14, border: '1.5px dashed var(--z-border)', borderRadius: 10 }}>Sin movimiento esta semana</div>}
          </div>
        })}
      </div>
    </div>
  </section>
}

const TONOS = { warning: 'var(--z-warning)', error: 'var(--z-error)', primary: 'var(--z-primary)', success: 'var(--z-success)', '': 'var(--z-text-3)' }
function Tarjeta({ tag, tono = '', texto, meta, accion, onClick }) {
  return <div style={{ background: 'var(--z-card)', border: '1px solid var(--z-border)', borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}>
    <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: TONOS[tono] }}>{tag}</span>
    <span style={{ fontSize: 13, lineHeight: 1.35 }}>{texto}</span>
    {(meta || accion) && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {meta && <span style={{ fontSize: 11.5, color: 'var(--z-text-3)' }}>{meta}</span>}
      {accion && <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={onClick}>{accion}</button>}
    </div>}
  </div>
}
const nombre = (ag, s) => ag.find(a => a.slug === s)?.nombre || s

function Leyenda() {
  return <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--z-text-2)', marginTop: 8 }}>
    {Object.entries(ESTADO_TXT).map(([k, t]) => <span key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ width: 10, height: 10, borderRadius: 5, background: COLOR_ESTADO[k] }} />{t}</span>)}
    <span>· El número al lado del nombre es lo que espera tu aprobación.</span>
  </div>
}

function TarjetaAgente({ a, activo, onClick }) {
  return <button onClick={onClick} className="z-glass" style={{ textAlign: 'left', borderRadius: 'var(--radius-lg)', padding: 12, border: activo ? '1px solid var(--z-primary)' : '1px solid var(--z-border)', cursor: 'pointer', color: 'inherit', background: undefined }}>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <span style={{ width: 12, height: 12, borderRadius: 6, background: COLOR_ESTADO[a.estado], flexShrink: 0 }} />
      <strong>{a.nombre}</strong><span style={{ fontSize: 12, color: 'var(--z-text-3)' }}>{a.puesto}</span>
      {a.pendientes > 0 && <span className="badge badge-warning" style={{ marginLeft: 'auto' }}>{a.pendientes}</span>}
    </div>
    <div style={{ fontSize: 12.5, color: 'var(--z-text-2)', marginTop: 6 }}>{a.estado === 'trabado' ? a.bloqueo : a.ultima?.tarea || a.descripcion}</div>
    {a.ultima?.at && <div style={{ fontSize: 11.5, color: 'var(--z-text-3)', marginTop: 4 }}>{hace(a.ultima.at)}</div>}
  </button>
}

// Barra de equipo: cuántos trabajan, esperan aprobación o están trabados (los mismos estados de oficina_estado). Tocar un contador resalta a esos agentes en la escena.
function BarraEquipo({ agentes, filtro, onFiltro }) {
  return <div role="group" aria-label="Resumen del equipo" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
    <strong style={{ fontSize: 14, marginRight: 4 }}>Equipo · {agentes.length}</strong>
    {['trabajando', 'esperando', 'trabado'].map(k => <button key={k} type="button" className="z-chip ofp-chip" aria-pressed={filtro === k} onClick={() => onFiltro(filtro === k ? '' : k)}>
      <span style={{ width: 10, height: 10, borderRadius: 5, background: COLOR_ESTADO[k] }} />
      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{agentes.filter(a => a.estado === k).length}</strong> {ESTADO_TXT[k]}
    </button>)}
    {filtro && <button type="button" className="btn btn-quiet btn-sm ofp-chip" onClick={() => onFiltro('')}>Ver a todos</button>}
  </div>
}

const fechaHora = iso => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const RESULTADO = { hecho: ['Hecho', 'success'], trabajando: ['En curso', 'primary'], esperando: ['Esperando', 'warning'], trabado: ['Trabado', 'error'] }
const supervisa = slug => slug === 'zebrano' ? 'Alfred. Lo que propone lo aprueba admin, gestión o ventas acá o en Alfred.' : 'Zebrano (jefe de oficina). Lo que propone lo aprueba admin, gestión o ventas acá o en Alfred.'
const PESTANAS = [['chat', 'Chat'], ['hecho', 'Hecho'], ['pendiente', 'Pendiente']]
const quieto = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Panel del agente: lateral en escritorio (la escena sigue visible y lo resalta), hoja que sube desde abajo en celular.
function PanelAgente({ a, movil, usuario, ultimaAct, onCerrar, onCambio }) {
  const [tab, setTab] = useState('chat'), [saliendo, setSaliendo] = useState(false)
  const [act, setAct] = useState([]), [props, setProps] = useState([]), [resultados, setResultados] = useState({}), [cargando, setCargando] = useState(true)
  const [msgs, setMsgs] = useState([])
  const ref = useRef(null), volver = useRef(document.activeElement)

  const traer = useCallback(async () => {
    const [{ data: ac }, { data: pr }] = await Promise.all([
      supabase.from('agentes_actividad').select('id,estado,tarea,hacia,ref_tipo,ref_id,created_at').eq('agente', a.slug).order('created_at', { ascending: false }).limit(40),
      supabase.from('agente_propuestas').select('id,tipo,titulo,descripcion,accion,estado,prioridad,created_at,error').eq('agente', a.slug).in('estado', ['nueva', 'enviada', 'error_envio']).order('created_at', { ascending: false }).limit(30),
    ])
    const ids = [...new Set((ac || []).filter(x => x.ref_tipo === 'propuesta' && x.estado === 'hecho').map(x => x.ref_id))], res = {}
    if (ids.length) { const { data } = await supabase.from('agente_propuestas').select('id,resultado').in('id', ids); (data || []).forEach(p => { res[p.id] = p.resultado }) }
    setAct(ac || []); setProps(pr || []); setResultados(res); setCargando(false)
  }, [a.slug])
  useEffect(() => { traer() }, [traer, a.pendientes, ultimaAct])

  const traerMsgs = useCallback(async () => {
    if (!usuario) return
    const { data } = await supabase.from('agente_mensajes').select('id,autor,texto,estado,via,created_at').eq('agente', a.slug).eq('usuario', usuario).order('created_at').limit(200)
    setMsgs(data || [])
  }, [a.slug, usuario])
  useEffect(() => {
    traerMsgs()
    const ch = supabase.channel('oficina-chat-' + a.slug).on('postgres_changes', { event: '*', schema: 'public', table: 'agente_mensajes', filter: `agente=eq.${a.slug}` }, traerMsgs).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [traerMsgs, a.slug])

  const cerrar = useCallback(() => { if (quieto()) return onCerrar(); setSaliendo(true); setTimeout(onCerrar, 180) }, [onCerrar])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') cerrar() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [cerrar])
  useEffect(() => { ref.current?.querySelector('[role="tab"][aria-selected="true"]')?.focus(); const v = volver.current; return () => v?.focus?.() }, [])

  // Celular: la hoja es modal, el foco no se escapa.
  const trampa = e => {
    if (!movil || e.key !== 'Tab') return
    const f = [...ref.current.querySelectorAll('button:not(:disabled),a[href],textarea,[tabindex="0"]')]
    if (!f.length) return
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
  }
  const flechas = e => {
    const i = PESTANAS.findIndex(([k]) => k === tab), n = PESTANAS.length
    const j = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (j < 0) return
    e.preventDefault(); setTab(PESTANAS[j][0]); ref.current.querySelector(`#ofp-tab-${PESTANAS[j][0]}`)?.focus()
  }
  const enCola = msgs.filter(m => m.autor === 'usuario' && m.estado === 'pendiente')
  const facturas = a.slug === 'guatambu' ? Math.max(0, a.pendientes - props.length) : 0
  const nPend = props.length + enCola.length + facturas

  // Portal al body: dentro de la página (con animación y vidrio) "fixed" quedaría atado a su contenedor.
  return createPortal(<>
    <style>{CSS_PANEL}</style>
    {movil && <div className={`ofp-fondo${saliendo ? ' sale' : ''}`} onClick={cerrar} aria-hidden="true" />}
    <aside ref={ref} role="dialog" aria-modal={movil} aria-labelledby="ofp-titulo" className={`z-drawer ofp ${movil ? 'hoja' : 'lado'}${saliendo ? ' sale' : ''}`} onKeyDown={trampa}>
      {movil && <div className="ofp-asa" aria-hidden="true" />}
      <div className="z-drawer-head ofp-cab">
        <Avatar a={a} tam={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="ofp-titulo" style={{ fontSize: 16.5, fontWeight: 700, margin: 0 }}>{a.nombre}</h2>
          <div style={{ fontSize: 12.5, color: 'var(--z-text-3)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {a.puesto} · <span style={{ width: 8, height: 8, borderRadius: 4, background: COLOR_ESTADO[a.estado] }} />{ESTADO_TXT[a.estado]}
            {a.pagina && <Link to={a.pagina} style={{ fontSize: 12.5 }}>Abrir su página →</Link>}
          </div>
        </div>
        <button type="button" className="btn btn-quiet ofp-x" onClick={cerrar} aria-label={`Cerrar el panel de ${a.nombre}`}>✕</button>
      </div>
      <div role="tablist" aria-label={`Secciones de ${a.nombre}`} className="ofp-tabs" onKeyDown={flechas}>
        {PESTANAS.map(([k, t]) => <button key={k} type="button" role="tab" id={`ofp-tab-${k}`} aria-selected={tab === k} aria-controls={`ofp-tp-${k}`} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>
          {t}{k === 'pendiente' && nPend > 0 && <span className="badge badge-warning">{nPend}</span>}
        </button>)}
      </div>
      <div role="tabpanel" id={`ofp-tp-${tab}`} aria-labelledby={`ofp-tab-${tab}`} className="z-drawer-body ofp-cuerpo" tabIndex={tab === 'chat' ? -1 : 0}>
        {tab === 'chat' && <Chat a={a} msgs={msgs} sinUsuario={!usuario} onEnviado={traerMsgs} />}

        {tab === 'hecho' && (cargando ? <div style={{ fontSize: 13 }}>Cargando…</div>
          : act.length === 0 ? <div className="ofp-vacio">Todavía sin actividad registrada.</div>
          : <ol className="ofp-lista">{act.map(x => {
              const [r, tono] = RESULTADO[x.estado] || [x.estado, '']
              return <li key={x.id}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                  <time dateTime={x.created_at} style={{ fontSize: 12, color: 'var(--z-text-3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fechaHora(x.created_at)}</time>
                  <span className={`badge badge-${tono}`} style={{ marginLeft: 'auto' }}>{x.ref_tipo === 'mensaje' ? 'Chat' : r}</span>
                </div>
                <div style={{ fontSize: 13.5, marginTop: 3 }}>{x.tarea}</div>
                {resultados[x.ref_id] && <div style={{ fontSize: 12.5, color: 'var(--z-text-2)', marginTop: 2 }}>Resultado: {resultados[x.ref_id]}</div>}
              </li>
            })}</ol>)}

        {tab === 'pendiente' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13 }}><span style={titulo}>Lo supervisa</span><div style={{ marginTop: 4, color: 'var(--z-text-2)' }}>{supervisa(a.slug)}</div></div>
          {a.bloqueo && <div style={{ fontSize: 13, padding: '8px 10px', borderRadius: 8, background: 'rgb(229 72 77 / 0.1)', color: 'var(--z-error)' }}><strong>Trabado: </strong>{a.bloqueo}</div>}
          {a.estado === 'trabajando' && a.ultima?.tarea && <div style={{ fontSize: 13 }}><span style={titulo}>En curso</span><div style={{ marginTop: 4 }}>{a.ultima.tarea} <span style={{ color: 'var(--z-text-3)' }}>· {hace(a.ultima.at)}</span></div></div>}
          <div>
            <div style={{ ...titulo, marginBottom: 6 }}>Espera aprobación · {props.length}</div>
            {cargando ? <div style={{ fontSize: 13 }}>Cargando…</div> : props.length === 0 ? <div className="ofp-vacio">Nada para aprobar.</div>
              : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{props.map(p => <Propuesta key={p.id} p={p} onListo={() => { traer(); onCambio() }} />)}</div>}
          </div>
          {facturas > 0 && <div style={{ fontSize: 13 }}><span style={titulo}>En cola</span><div style={{ marginTop: 4 }}>{facturas} factura{facturas > 1 ? 's' : ''} de compra por revisar · <Link to="/compras">Ir a Compras →</Link></div></div>}
          <div>
            <div style={{ ...titulo, marginBottom: 6 }}>Tus mensajes sin respuesta · {enCola.length}</div>
            {enCola.length === 0 ? <div className="ofp-vacio">No tiene mensajes tuyos en cola.</div>
              : enCola.map(m => <div key={m.id} style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid var(--z-border)' }}>{m.texto}<div style={{ fontSize: 11.5, color: 'var(--z-text-3)' }}>{fechaHora(m.created_at)} · pendiente de respuesta</div></div>)}
          </div>
        </div>}
      </div>
    </aside>
  </>, document.body)
}

// Chat directo: lo que se escribe queda en agente_mensajes con el usuario. No se inventan respuestas: solo se muestran las que llegan.
function Chat({ a, msgs, sinUsuario, onEnviado }) {
  const [txt, setTxt] = useState(''), [enviando, setEnviando] = useState(false), [err, setErr] = useState('')
  const fin = useRef(null)
  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }) }, [msgs.length])
  async function enviar(e) {
    e.preventDefault()
    const t = txt.trim(); if (!t || enviando) return
    setEnviando(true); setErr('')
    const { error } = await supabase.rpc('oficina_mensaje', { p_agente: a.slug, p_texto: t })
    if (error) setErr('No se pudo enviar: ' + error.message); else { setTxt(''); onEnviado() }
    setEnviando(false)
  }
  const pendiente = msgs.some(m => m.autor === 'usuario' && m.estado === 'pendiente')
  return <div className="ofp-chat">
    <div className="ofp-msgs" role="log" aria-live="polite" aria-label={`Conversación con ${a.nombre}`}>
      {msgs.length === 0 && <div className="ofp-vacio">Escribile a {a.nombre} un pedido, una pregunta o una corrección. Queda registrado con tu usuario y lo ven Zebrano y Alfred.</div>}
      {msgs.map(m => <div key={m.id} className={`ofp-msg ${m.autor === 'usuario' ? 'yo' : 'el'}`}>
        <div style={{ whiteSpace: 'pre-wrap' }}>{m.texto}</div>
        <span>{m.autor === 'usuario' ? 'Vos' : a.nombre} · {fechaHora(m.created_at)}{m.autor === 'usuario' ? (m.estado === 'pendiente' ? ' · enviado, pendiente de respuesta' : ' · respondido') : m.via === 'alfred' ? ' · vía Alfred' : ''}</span>
      </div>)}
      <div ref={fin} />
    </div>
    {pendiente && <div className="ofp-aviso" role="status">Mensaje enviado, pendiente de respuesta. {a.nombre} todavía no tiene chat directo: tu mensaje quedó en su cola y Alfred lo lee. La respuesta aparece acá cuando llegue.</div>}
    {err && <div role="alert" style={{ fontSize: 12.5, color: 'var(--z-error)' }}>{err}</div>}
    <form onSubmit={enviar} className="ofp-form">
      <textarea value={txt} onChange={e => setTxt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) enviar(e) }} rows={2} maxLength={4000}
        placeholder={`Mensaje para ${a.nombre}…`} aria-label={`Mensaje para ${a.nombre}`} disabled={sinUsuario} />
      <button type="submit" className="btn btn-primary" disabled={enviando || sinUsuario || !txt.trim()}>{enviando ? 'Enviando…' : 'Enviar'}</button>
    </form>
  </div>
}

const CSS_PANEL = `
.ofp-chip{min-height:44px}
.ofp{position:fixed;z-index:96;border:1px solid var(--z-border);color:var(--z-text);background:rgb(var(--z-surface-c))}
.ofp.lado{top:12px;right:12px;bottom:12px;height:auto;width:min(440px,calc(100vw - 24px));border-radius:18px;animation:ofpLado .22s var(--z-ease) both}
.ofp.lado.sale{animation:ofpLadoSale .18s ease-in forwards}
.ofp.hoja{left:0;right:0;bottom:0;top:auto;width:100%;height:92vh;height:92dvh;border-radius:20px 20px 0 0;animation:ofpHoja .28s var(--z-ease) both}
.ofp.hoja.sale{animation:ofpHojaSale .18s ease-in forwards}
.ofp-fondo{position:fixed;inset:0;z-index:95;background:rgb(12 18 24 / .4);animation:ofpFade .2s both}
.ofp-fondo.sale{animation:ofpFade .18s reverse forwards}
.ofp-asa{width:40px;height:5px;border-radius:3px;background:var(--z-border-hover);margin:8px auto 0;flex-shrink:0}
.ofp-cab{height:auto;padding:12px 10px 12px 18px;border-bottom:0}
.ofp-x{min-width:44px;min-height:44px;font-size:16px}
.ofp-tabs{display:flex;gap:4px;padding:4px;margin:0 16px;background:var(--z-bg-2);border-radius:12px;flex-shrink:0}
.ofp-tabs [role=tab]{flex:1;min-height:44px;border:0;border-radius:9px;background:transparent;font:inherit;font-weight:600;font-size:14px;color:var(--z-text-2);cursor:pointer;display:flex;gap:6px;align-items:center;justify-content:center}
.ofp-tabs [role=tab][aria-selected=true]{background:rgb(var(--z-surface-c));color:var(--z-text);box-shadow:0 1px 3px rgb(0 0 0 / .14)}
.ofp-tabs [role=tab]:focus-visible,.ofp-cuerpo:focus-visible{outline:2px solid var(--z-primary);outline-offset:1px}
.ofp-cuerpo{padding:14px 16px;display:flex;flex-direction:column;min-height:0}
.ofp-vacio{font-size:13px;color:var(--z-text-3)}
.ofp-lista{list-style:none;margin:0;padding:0}
.ofp-lista li{padding:9px 0;border-bottom:1px solid var(--z-border)}
.ofp-chat{display:flex;flex-direction:column;gap:8px;flex:1;min-height:0}
.ofp-msgs{flex:1;min-height:120px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:2px}
.ofp-msg{max-width:85%;padding:8px 11px;border-radius:14px;font-size:13.5px;line-height:1.4}
.ofp-msg span{display:block;font-size:11px;margin-top:4px;opacity:.75}
.ofp-msg.yo{align-self:flex-end;background:rgb(var(--z-primary-c));color:rgb(var(--z-on-primary-c));border-bottom-right-radius:4px}
.ofp-msg.el{align-self:flex-start;background:var(--z-bg-2);border:1px solid var(--z-border);border-bottom-left-radius:4px}
.ofp-aviso{font-size:12.5px;padding:8px 10px;border-radius:10px;background:rgb(242 176 30 / .13);color:var(--z-text-2)}
.ofp-form{display:flex;gap:8px;align-items:flex-end}
.ofp-form textarea{flex:1;resize:none;font-size:14px;min-height:44px}
.ofp-form .btn{min-height:44px}
@keyframes ofpLado{from{transform:translateX(28px);opacity:0}}
@keyframes ofpLadoSale{to{transform:translateX(28px);opacity:0}}
@keyframes ofpHoja{from{transform:translateY(100%)}}
@keyframes ofpHojaSale{to{transform:translateY(100%)}}
@keyframes ofpFade{from{opacity:0}}
@media (prefers-reduced-motion: reduce){.ofp,.ofp-fondo{animation:none!important}}
`

function Propuesta({ p, onListo }) {
  const textoBase = p.accion?.texto || ''
  const [abierta, setAbierta] = useState(false), [texto, setTexto] = useState(textoBase), [ocupado, setOcupado] = useState(false), [res, setRes] = useState('')
  async function resolver(decision) {
    setOcupado(true); setRes('')
    try {
      const r = await fetch(FN_OFICINA, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ propuesta_id: p.id, decision, texto_final: texto !== textoBase ? texto : undefined }) })
      const d = await r.json()
      if (!d.ok) throw new Error(d.error || 'error')
      setRes(d.resultado || 'Listo.'); setTimeout(onListo, 1200)
    } catch (e) { setRes('No se pudo: ' + e.message) }
    setOcupado(false)
  }
  return <div style={{ border: '1px solid var(--z-border)', borderRadius: 10, padding: 10, fontSize: 13 }}>
    <div style={{ display: 'flex', gap: 6 }}><strong style={{ flex: 1 }}>{p.titulo || p.tipo}</strong>{p.prioridad === 'alta' && <span className="badge badge-warning">alta</span>}</div>
    {p.descripcion && <div style={{ color: 'var(--z-text-2)', marginTop: 4 }}>{p.descripcion}</div>}
    {p.estado === 'enviada' && <div style={{ fontSize: 11.5, color: 'var(--z-text-3)', marginTop: 4 }}>También está en la cola de Alfred.</div>}
    {textoBase && <>
      <button className="btn btn-quiet btn-sm" style={{ padding: 0, marginTop: 4 }} onClick={() => setAbierta(x => !x)}>{abierta ? 'Ocultar texto' : 'Ver y corregir el texto'}</button>
      {abierta && <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={6} style={{ width: '100%', marginTop: 6, fontSize: 13 }} aria-label="Texto a enviar" />}
    </>}
    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <button className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => resolver('aprobar')}>{texto !== textoBase ? 'Aprobar con la corrección' : 'Aprobar'}</button>
      <button className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => resolver('descartar')}>Descartar</button>
      {res && <span style={{ fontSize: 12.5, color: res.startsWith('No se pudo') ? 'var(--z-error)' : 'var(--z-text-2)' }}>{res}</span>}
    </div>
  </div>
}
