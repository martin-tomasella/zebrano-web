import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AREAS, COLOR_ESTADO } from '../lib/oficina'

// Oficina virtual de agentes — planta cenital luminosa (20/12/2026, reemplaza la escena 3D):
// piso claro, ventanales con la ciudad, paneles bajos, escritorios individuales y bancos compartidos, bibliotecas, plantas,
// sala de reuniones y living. Cada puesto lleva su número en un círculo claro.
// Cada agente se mueve según su estado real de oficina_estado(): trabajando = tipea; esperando/trabado = indicador que late;
// libre = se levanta y camina al living (o a la sala de reuniones si trabajó en las últimas 24 h). Los pases caminan de un puesto al otro.
// SVG puro, sin librerías ni imágenes. Unidades del plano: 1200 × 800. Respeta prefers-reduced-motion.

const W = 1200, H = 800, CY = 445, VEL = 120 // CY: pasillo central; VEL: unidades por segundo al caminar
const TXT = { trabajando: 'trabajando', esperando: 'esperando tu aprobación', trabado: 'trabado', libre: 'sin tareas' }
const MODO = { trabajando: 'tipea', esperando: 'espera', trabado: 'trabado', libre: 'libre' }
const PIEL = ['#e9c4a3', '#c99a74', '#a8754f', '#f1d2b8', '#7d5238']
const PELO = ['#2a2420', '#5a4030', '#16130f', '#8c6a4a', '#3d3a38']
const FUENTE = "'Instrument Sans', Inter, system-ui, sans-serif"

const rot = ([x, y], f) => { const a = f * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c] }
const hacia = (x0, y0, x1, y1) => Math.atan2(x1 - x0, -(y1 - y0)) * 180 / Math.PI
const rnd = i => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x) }

// Puestos: silla en (x, y) mirando a f grados (0 = arriba). salida = camino desde el puesto hasta el pasillo central.
const izq = y => ({ x: 170, y, f: -90, salida: [[205, y], [265, y], [265, CY]] })
const lado = x => (x < 450 ? 300 : 600)
const bancoN = (x, y) => ({ x, y, f: 180, banco: true, salida: [[x, y - 28], [lado(x), y - 28], [lado(x), CY]] })
const bancoS = (x, y) => ({ x, y, f: 0, banco: true, salida: [[x, y + 28], [lado(x), y + 28], [lado(x), CY]] })
const PUESTOS = {
  comercial: [bancoN(390, 100), bancoN(510, 100), bancoS(390, 230), bancoS(510, 230)],
  diseno: [izq(150)],
  contenidos: [izq(320)],
  operaciones: [izq(610)],
  direccion: [{ x: 740, y: 170, f: 0, salida: [[740, 205], [740, CY]] }],
  mercado: [{ x: 450, y: 520, f: 180, salida: [[450, 492], [450, CY]] }],
}
const BANCO_LIBRE = [bancoN(390, 285), bancoN(510, 285), bancoS(390, 415), bancoS(510, 415)]
const TODOS = [...Object.values(PUESTOS).flat(), ...BANCO_LIBRE]

// Sala de reuniones (mesa en 880..1080 × 580..660) y living (mesa ratona en 1015, 215)
const MESA = [980, 620], RATONA = [1015, 215]
const SILLAS_SALA = [[980, 555, 180], [980, 685, 0], [920, 555, 180], [1040, 685, 0], [1040, 555, 180], [920, 685, 0], [850, 620, 90], [1110, 620, -90]]
const SALA = SILLAS_SALA.map(([x, y, f]) => {
  const [dx, dy] = rot([0, -10], f)
  const salida = f === 180 ? [[x, 522], [775, 522], [775, CY]] : f === 0 ? [[x, 718], [775, 718], [775, CY]] : f === 90 ? [[815, 620], [775, 620], [775, CY]] : [[1110, 522], [775, 522], [775, CY]]
  return { x: x + dx, y: y + dy, f, salida }
})
const LIVING = [
  // En orden de llenado, alternando sillón de arriba, sillón de la derecha y sillón individual para que no se encimen los carteles
  [980, 100, [[980, 135], [935, 135], [935, CY]]], [1112, 195, [[1075, 195], [1075, CY]]], [972, 315, [[972, CY]]],
  [1065, 100, [[1065, 135], [935, 135], [935, CY]]], [1112, 265, [[1075, 265], [1075, CY]]], [1112, 135, [[1075, 135], [1075, CY]]],
].map(([x, y, salida]) => ({ x, y, f: hacia(x, y, ...RATONA), salida }))
// Recuadros para la cámara por área
const ZONAS = { comercial: [300, 58, 310, 400], diseno: [58, 58, 220, 190], contenidos: [58, 240, 220, 180], operaciones: [58, 515, 220, 260], direccion: [650, 58, 250, 250], mercado: [370, 480, 170, 170], descanso: [905, 58, 275, 360] }

const enSilla = s => { const [dx, dy] = rot([0, -12], s.f); return { x: s.x + dx, y: s.y + dy, f: s.f, salida: s.salida } }
const ruta = (A, B) => [...A.salida, ...[...B.salida].reverse(), [B.x, B.y]]

// Quién se sienta dónde (por orden de AREAS) y a dónde va cada uno según su estado.
function armar(agentes) {
  const orden = Object.keys(AREAS), idx = a => (orden.includes(a.area) ? orden.indexOf(a.area) : 99)
  const ordenados = [...agentes].sort((x, y) => idx(x) - idx(y))
  const usados = {}, ocupa = new Map(), escritorio = {}, destino = {}
  let n = 0, extra = 0, ks = 0, kl = 0
  ordenados.forEach(a => {
    const i = usados[a.area] = (usados[a.area] ?? -1) + 1
    const seat = PUESTOS[a.area]?.[i] || BANCO_LIBRE[extra++ % BANCO_LIBRE.length]
    ocupa.set(seat, { a, numero: ++n }); escritorio[a.slug] = enSilla(seat)
  })
  const ahora = Date.now()
  ordenados.forEach(a => {
    if (a.estado !== 'libre') { destino[a.slug] = { ...escritorio[a.slug], key: 'p' } ; return }
    const ult = a.ultima?.at ? new Date(a.ultima.at).getTime() : 0
    if (ult && ahora - ult < 864e5) { const k = ks++; destino[a.slug] = { ...SALA[k % SALA.length], key: 's' + k } }
    else { const k = kl++; destino[a.slug] = { ...LIVING[k % LIVING.length], key: 'l' + k } }
  })
  return { ordenados, ocupa, escritorio, destino, n }
}

const largo = r => r.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - r[i][0], p[1] - r[i][1]), 0)
function enRuta(r, d) {
  for (let i = 1; i < r.length; i++) {
    const [x0, y0] = r[i - 1], [x1, y1] = r[i], L = Math.hypot(x1 - x0, y1 - y0)
    if (d <= L || i === r.length - 1) { const u = L ? Math.min(1, d / L) : 1; return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, hacia(x0, y0, x1, y1)] }
    d -= L
  }
  return [r[0][0], r[0][1], 0]
}

export default function OficinaPlano({ datos, vista, seguir, onSelect, alto }) {
  const agentes = useMemo(() => datos?.agentes || [], [datos])
  const plan = useMemo(() => armar(agentes), [agentes])
  const pases = useMemo(() => (datos?.pases || []).slice(0, 3).map((ps, k) => {
    const de = plan.escritorio[ps.de], a = plan.escritorio[ps.a], ag = agentes.find(x => x.slug === ps.de), dest = agentes.find(x => x.slug === ps.a)
    if (!de || !a || !ag) return null
    const r = [[de.x, de.y], ...ruta(de, a)]
    return { k, ag, texto: `${ag.nombre} → ${dest?.nombre}`, r, L: largo(r) }
  }).filter(Boolean), [datos, plan, agentes])
  const refs = useRef({ cuerpo: {}, tag: {}, pase: {} }), cam = useRef(null)
  const st = useRef({ est: {}, cam: { x: W / 2, y: H / 2, k: 1 }, quieto: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches })

  const aplicar = (slug, e) => {
    const c = refs.current.cuerpo[slug], t = refs.current.tag[slug]; if (!c) return
    const camina = e.ruta.length > 0 && e.espera <= 0
    c.setAttribute('transform', `translate(${e.x.toFixed(1)} ${e.y.toFixed(1)}) rotate(${e.r.toFixed(1)})`)
    t?.setAttribute('transform', `translate(${e.x.toFixed(1)} ${e.y.toFixed(1)})`)
    if (camina !== e.camina) { e.camina = camina; c.classList.toggle('ofi-camina', camina); t?.classList.toggle('ofi-camina', camina) }
  }

  // Cada vez que llegan datos: a cada agente se le asigna su destino y, si cambió, una ruta por el pasillo.
  useLayoutEffect(() => {
    const s = st.current, vivos = new Set()
    plan.ordenados.forEach((a, i) => {
      vivos.add(a.slug)
      const B = plan.destino[a.slug], key = B.key, e = s.est[a.slug]
      if (!e) {
        const A = plan.escritorio[a.slug]
        const n = s.est[a.slug] = { x: A.x, y: A.y, r: A.f, rt: A.f, key: 'p', lugar: A, ruta: [], espera: 0 }
        if (key !== 'p') { n.ruta = ruta(A, B); n.espera = 0.8 + i * 0.5; n.key = key; n.lugar = B }
      } else if (e.key !== key) {
        e.ruta = e.ruta.length ? [[e.x, CY], ...[...B.salida].reverse(), [B.x, B.y]] : ruta(e.lugar, B)
        e.espera = 0; e.key = key; e.lugar = B
      } else e.lugar = B
      const e2 = s.est[a.slug]
      if (s.quieto) { e2.x = B.x; e2.y = B.y; e2.r = e2.rt = B.f; e2.ruta = [] }
      aplicar(a.slug, e2)
    })
    Object.keys(s.est).forEach(k => { if (!vivos.has(k)) delete s.est[k] })
  }, [plan])

  useEffect(() => { st.current.vista = vista; st.current.seguir = seguir }, [vista, seguir])

  // Bucle de animación: caminar, girar, pases y cámara.
  useEffect(() => {
    let raf = 0, prev = performance.now()
    const paso = now => {
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now
      const s = st.current
      for (const [slug, e] of Object.entries(s.est)) {
        if (e.espera > 0) e.espera -= dt
        else if (e.ruta.length) {
          let d = VEL * dt
          while (d > 0 && e.ruta.length) {
            const [tx, ty] = e.ruta[0], dx = tx - e.x, dy = ty - e.y, L = Math.hypot(dx, dy)
            if (L <= d) { e.x = tx; e.y = ty; d -= L; e.ruta.shift() } else { e.x += dx / L * d; e.y += dy / L * d; e.rt = hacia(0, 0, dx, dy); d = 0 }
          }
          if (!e.ruta.length) e.rt = e.lugar.f
        }
        const dif = ((e.rt - e.r + 540) % 360) - 180
        e.r += s.quieto ? dif : dif * Math.min(1, dt * 9)
        aplicar(slug, e)
      }
      for (const p of s.pases || []) {
        const el = refs.current.pase[p.k]; if (!el) continue
        const ciclo = p.L / VEL + 2.5, d = s.quieto ? p.L / 2 : ((now / 1000 + p.k * 4) % ciclo) * VEL
        el.style.display = d <= p.L ? '' : 'none'
        const [x, y, r] = enRuta(p.r, d)
        el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); el.firstChild.setAttribute('transform', `rotate(${r.toFixed(1)})`)
      }
      // Cámara: plano general, un área o seguir a un agente
      let obj = { x: W / 2, y: H / 2, k: 1 }
      const z = ZONAS[s.vista], e = s.est[s.seguir]
      if (e) obj = { x: e.x, y: e.y, k: 2.2 }
      else if (z) obj = { x: z[0] + z[2] / 2, y: z[1] + z[3] / 2, k: Math.min(3, Math.min(W / z[2], H / z[3]) * 0.85) }
      const c = s.cam, u = s.quieto ? 1 : Math.min(1, dt * 4)
      c.k += (obj.k - c.k) * u; c.x += (obj.x - c.x) * u; c.y += (obj.y - c.y) * u
      const mx = W / 2 / c.k, my = H / 2 / c.k, cx = Math.min(W - mx, Math.max(mx, c.x)), cy = Math.min(H - my, Math.max(my, c.y))
      cam.current?.setAttribute('transform', `translate(${(W / 2 - cx * c.k).toFixed(1)} ${(H / 2 - cy * c.k).toFixed(1)}) scale(${c.k.toFixed(3)})`)
      raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [])
  useEffect(() => { st.current.pases = pases }, [pases])

  const elegir = slug => onSelect?.(slug)
  const tecla = slug => ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); elegir(slug) } }
  const fuera = new Set(plan.ordenados.filter(a => plan.destino[a.slug].key !== 'p').map(a => a.slug))

  const svg = <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="ofi" role="img"
    aria-label="Oficina de agentes de Zebrano vista desde arriba. Tocá un agente para ver su bandeja."
    style={alto ? { width: '100%', height: '100%', display: 'block' } : { width: '100%', minWidth: 700, display: 'block' }}>
    <style>{CSS}</style>
    <Defs />
    <rect width={W} height={H} fill="#ddd5c8" />
    <g ref={cam}>
      <Plano />
      {TODOS.map((s, i) => { const o = plan.ocupa.get(s); return <Puesto key={i} s={s} estado={o && !fuera.has(o.a.slug) ? o.a.estado : null} ocupado={!!o} /> })}
      {TODOS.map((s, i) => { const o = plan.ocupa.get(s); if (!o) return null; const [dx, dy] = rot(s.banco ? [-36, 8] : [-50, -82], s.f); return <Numero key={i} x={s.x + dx} y={s.y + dy} n={o.numero} /> })}
      <Numero x={MESA[0]} y={MESA[1]} n={plan.n + 1} />
      <Numero x={RATONA[0]} y={RATONA[1]} n={plan.n + 2} />
      {plan.ordenados.map((a, i) => <g key={a.slug} ref={el => { refs.current.cuerpo[a.slug] = el }} className={`ofi-p ofi-${MODO[a.estado] || 'libre'}`}
        role="button" tabIndex={0} aria-label={`${a.nombre}, ${a.puesto || ''}: ${TXT[a.estado] || a.estado}${a.pendientes ? `, ${a.pendientes} por aprobar` : ''}`}
        onClick={() => elegir(a.slug)} onKeyDown={tecla(a.slug)}>
        <title>{`${a.nombre} · ${TXT[a.estado] || a.estado}`}</title>
        <Persona color={a.color} semilla={a.slug.length * 3 + i} />
      </g>)}
      {pases.map(p => <g key={'w' + p.k} ref={el => { refs.current.pase[p.k] = el }} className="ofi-camina" style={{ pointerEvents: 'none' }}>
        <g><Persona color={p.ag.color} semilla={p.ag.slug.length * 3 + 1} carpeta /></g>
        <Cartel nombre={p.texto} punto="#e0218a" />
      </g>)}
      {plan.ordenados.map(a => <g key={a.slug} ref={el => { refs.current.tag[a.slug] = el }} className={`ofi-p ofi-${MODO[a.estado] || 'libre'}`} onClick={() => elegir(a.slug)} aria-hidden="true">
        <Cartel nombre={a.nombre} punto={COLOR_ESTADO[a.estado]} badge={a.pendientes || 0} />
      </g>)}
    </g>
  </svg>

  return alto
    ? <div style={{ height: alto, borderRadius: 16, overflow: 'hidden', background: '#ddd5c8', border: '1px solid var(--z-border)' }}>{svg}</div>
    : <div style={{ borderRadius: 16, overflowX: 'auto', background: '#ddd5c8', border: '1px solid var(--z-border)' }}>{svg}</div>
}

// Persona vista desde arriba, mirando hacia -y. Piernas solo al caminar.
function Persona({ color, semilla, carpeta }) {
  const piel = PIEL[semilla % PIEL.length], pelo = PELO[semilla % PELO.length]
  return <g>
    <ellipse cx="3" cy="4" rx="17" ry="13" fill="rgb(70 50 30 / .16)" />
    <circle className="ofi-ind ofi-ind-e ofi-pulso" r="20" fill="none" stroke="#f2b01e" strokeWidth="3" />
    <circle className="ofi-ind ofi-ind-t ofi-pulso" r="20" fill="none" stroke="#e5484d" strokeWidth="3" />
    <g className="ofi-piernas">
      <rect className="ofi-pi" x="-8" y="-5" width="6" height="15" rx="3" fill="#2a2e36" />
      <rect className="ofi-pd" x="2" y="-5" width="6" height="15" rx="3" fill="#2a2e36" />
    </g>
    <g className="ofi-brazos">
      <g className="ofi-bi"><rect x="-16" y="-22" width="6" height="18" rx="3" fill={color} /><circle cx="-13" cy="-22" r="3" fill={piel} /></g>
      <g className="ofi-bd"><rect x="10" y="-22" width="6" height="18" rx="3" fill={color} /><circle cx="13" cy="-22" r="3" fill={piel} />
        {carpeta && <rect x="8" y="-30" width="12" height="15" rx="1.5" fill="#e0218a" />}</g>
    </g>
    <ellipse rx="14.5" ry="8.5" fill={color} stroke="rgb(0 0 0 / .18)" />
    <g className="ofi-cab"><circle cy="-1" r="7.8" fill={pelo} /><ellipse cy="-7" rx="4.6" ry="2.6" fill={piel} /></g>
  </g>
}

// Cartel con el estado, el nombre y lo que espera aprobación. No gira con la persona.
function Cartel({ nombre, punto, badge = 0 }) {
  // El ancho del nombre se mide en el navegador; la estimación sirve solo para el primer cuadro.
  const txt = useRef(null), [nw, setNw] = useState(nombre.length * 9)
  useLayoutEffect(() => { const w = txt.current?.getComputedTextLength?.(); if (w) setNw(w) }, [nombre])
  const bw = badge ? 12 + String(badge).length * 8.5 : 0, tot = 32 + nw + (badge ? bw + 6 : 0), x0 = -tot / 2, y0 = -52
  return <g className="ofi-tag" style={{ fontFamily: FUENTE }}>
    <rect className="pill" x={x0} y={y0} width={tot} height="24" rx="12" fill="rgb(255 255 255 / .94)" stroke="#d9cfc0" filter="url(#ofiSombraS)" />
    <circle cx={x0 + 13} cy={y0 + 12} r="5" fill={punto} />
    <text ref={txt} x={x0 + 23} y={y0 + 17} fontSize="15" fontWeight="600" fill="#2c261f">{nombre}</text>
    {badge > 0 && <><rect x={x0 + tot - bw - 4} y={y0 + 4} width={bw} height="16" rx="8" fill="#f2b01e" />
      <text x={x0 + tot - bw / 2 - 4} y={y0 + 16.5} fontSize="12.5" fontWeight="700" fill="#2a1d00" textAnchor="middle">{badge}</text></>}
    <g className="ofi-puntos" transform={`translate(${x0 + tot + 4} ${y0 + 4})`}>
      <rect width="28" height="16" rx="8" fill="#fff" stroke="#d9cfc0" />
      {[8, 14, 20].map((cx, i) => <circle key={cx} cx={cx} cy="8" r="2.2" fill="#2fbf71" style={{ animationDelay: `${i * 0.18}s` }} />)}
    </g>
    <g className="ofi-alerta" transform={`translate(${x0 + tot + 13} ${y0 + 12})`}>
      <circle r="9" fill="#e5484d" /><text y="4.5" fontSize="13" fontWeight="800" fill="#fff" textAnchor="middle">!</text>
    </g>
  </g>
}

const PANTALLA = { trabajando: '#5ec8ff', esperando: '#f2b01e', trabado: '#e5484d' }
// Escritorio (o lugar en un banco compartido) con monitor, teclado y silla. El monitor muestra el estado del agente.
const Puesto = memo(function Puesto({ s, estado, ocupado }) {
  const luz = PANTALLA[estado]
  return <g transform={`translate(${s.x} ${s.y}) rotate(${s.f})`}>
    <g filter="url(#ofiSombra)">
      {!s.banco && <rect x="-56" y="-72" width="112" height="44" rx="3" fill="#f8f5ef" stroke="#d5ccbe" />}
      <Silla />
    </g>
    {luz && <ellipse cy="-50" rx="30" ry="10" fill={luz} opacity=".22" />}
    <rect x="-24" y="-66" width="48" height="7" rx="1.5" fill="#2a2d33" />
    <rect className={estado ? `ofi-pant-${estado}` : undefined} x="-21" y="-59.5" width="42" height="2.5" fill={luz || '#555b63'} />
    <rect x="-17" y="-48" width="34" height="6" rx="1" fill="#e2ded7" stroke="#bdb6ab" strokeWidth=".8" />
    <ellipse cx="26" cy="-45" rx="3" ry="4" fill="#e2ded7" stroke="#bdb6ab" strokeWidth=".8" />
    {!s.banco && <><circle cx="-42" cy="-48" r="4.5" fill="#fff" stroke="#c9c1b4" /><circle cx="-42" cy="-48" r="2.6" fill="#7a5236" />
      <Planta x={44} y={-60} t={0.45} /></>}
    {!ocupado && <rect x="-32" y="-46" width="20" height="14" rx="1" fill="#fff" stroke="#d5ccbe" transform="rotate(-8)" />}
  </g>
})

const Silla = ({ x = 0, y = 0, f = 0 }) => <g transform={`translate(${x} ${y}) rotate(${f})`}>
  <rect x="-15" y="-14" width="30" height="28" rx="7" fill="#33363c" />
  <rect x="-16" y="9" width="32" height="9" rx="4" fill="#23262b" />
</g>

function Planta({ x, y, t = 1 }) {
  return <g transform={`translate(${x} ${y}) scale(${t})`}>
    <circle r="13" fill="#e7e2d9" stroke="#c9c0b2" strokeWidth="1.5" />
    {[0, 51, 103, 154, 206, 257, 309].map((a, i) => <ellipse key={a} rx="6" ry="15" fill={i % 2 ? '#4f8a4a' : '#3d7340'} transform={`rotate(${a}) translate(0 -9)`} />)}
    <circle r="5" fill="#5e9c55" />
  </g>
}

function Numero({ x, y, n }) {
  return <g transform={`translate(${x} ${y})`} filter="url(#ofiSombraS)" style={{ pointerEvents: 'none' }}>
    <circle r="14" fill="#fbf8f3" stroke="#c9bda9" strokeWidth="1.5" />
    <text y="5.5" fontSize="16" fontFamily="Georgia, 'Times New Roman', serif" fill="#4a4035" textAnchor="middle">{n}</text>
  </g>
}

function Biblioteca({ x, y, w, h }) {
  const vertical = h > w, n = Math.floor((vertical ? h : w) / 7)
  return <g filter="url(#ofiSombra)">
    <rect x={x} y={y} width={w} height={h} rx="2" fill="#c9a77c" stroke="#a9875c" />
    {Array.from({ length: n }, (_, i) => {
      const c = ['#7a5236', '#3e5a7a', '#b5651d', '#e8e1d4', '#5d6b4f', '#8b2f2f'][Math.floor(rnd(i + x) * 6)]
      return vertical ? <rect key={i} x={x + 4} y={y + 3 + i * 7} width={w - 8 - rnd(i) * 10} height="5" fill={c} />
        : <rect key={i} x={x + 3 + i * 7} y={y + 4} width="5" height={h - 8 - rnd(i) * 8} fill={c} />
    })}
  </g>
}

function Defs() {
  return <defs>
    <pattern id="ofiPiso" width="48" height="48" patternUnits="userSpaceOnUse">
      <rect width="48" height="48" fill="#efe8dc" /><path d="M48 0H0V48" fill="none" stroke="#e3dbcd" strokeWidth="1" />
    </pattern>
    <radialGradient id="ofiLuz" cx="0" cy="0" r="1.3"><stop offset="0" stopColor="#fff" stopOpacity=".25" /><stop offset="1" stopColor="#6b5236" stopOpacity=".12" /></radialGradient>
    <linearGradient id="ofiCielo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dbe8f0" /><stop offset="1" stopColor="#c3d5e1" /></linearGradient>
    <filter id="ofiSombra" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="5" dy="6" stdDeviation="3.5" floodColor="#5b4630" floodOpacity=".22" /></filter>
    <filter id="ofiSombraS" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="1" dy="2" stdDeviation="1.5" floodColor="#5b4630" floodOpacity=".25" /></filter>
    <filter id="ofiDifuso" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14" /></filter>
    <clipPath id="ofiPisoClip"><rect x="58" y="58" width="1112" height="712" /></clipPath>
  </defs>
}

// Ciudad detrás del vidrio: bloques de edificios en una franja de ventanal.
function Ventanal({ x, y, w, h, eje }) {
  const largoV = eje === 'h' ? w : h, prof = eje === 'h' ? h : w, bloques = []
  for (let p = 0, i = 0; p < largoV; i++) {
    const a = 12 + rnd(i + x + y) * 24, alt = prof * (0.35 + rnd(i * 7 + x) * 0.65), c = ['#9fb3c2', '#b7c6d1', '#8ea4b5', '#c9d5dd'][Math.floor(rnd(i * 3 + y) * 4)]
    bloques.push(eje === 'h' ? <rect key={i} x={x + p} y={y + h - alt} width={Math.min(a, largoV - p)} height={alt} fill={c} />
      : eje === 'i' ? <rect key={i} x={x + w - alt} y={y + p} width={alt} height={Math.min(a, largoV - p)} fill={c} />
      : <rect key={i} x={x} y={y + p} width={alt} height={Math.min(a, largoV - p)} fill={c} />)
    p += a + 2
  }
  const montantes = []
  for (let p = 0; p <= largoV; p += 62) montantes.push(eje === 'h' ? <rect key={p} x={x + p - 1.5} y={y} width="3" height={h} fill="#f4f2ee" /> : <rect key={p} x={x} y={y + p - 1.5} width={w} height="3" fill="#f4f2ee" />)
  return <g>
    <rect x={x} y={y} width={w} height={h} fill="url(#ofiCielo)" />{bloques}
    <rect x={x} y={y} width={w} height={h} fill="#fff" opacity=".22" />{montantes}
  </g>
}

// Todo lo fijo de la planta (no cambia con los datos).
const Plano = memo(function Plano() {
  const panel = (x, y, w, h, k) => <rect key={k} x={x} y={y} width={w} height={h} rx="2" fill="#f7f4ef" stroke="#d6cec2" />
  const rotulo = (t, x, y, ancla = 'start') => <text x={x} y={y} fontSize="12" fontWeight="600" letterSpacing="2.5" fill="#a99b86" textAnchor={ancla} style={{ fontFamily: FUENTE }}>{t}</text>
  return <g>
    <rect x="20" y="20" width="1160" height="760" fill="url(#ofiPiso)" />
    <rect x="750" y="480" width="420" height="290" fill="#e8e0d2" />
    <rect x="20" y="20" width="1160" height="760" fill="url(#ofiLuz)" />
    {/* Luz de ventana: franjas cálidas difusas que entran desde arriba a la izquierda */}
    <g clipPath="url(#ofiPisoClip)"><g filter="url(#ofiDifuso)" fill="#fff9ea" opacity=".55">
      {[70, 270, 480, 700].map(x => <polygon key={x} points={`${x},58 ${x + 75},58 ${x + 355},780 ${x + 280},780`} />)}
      {[120, 360].map(y => <polygon key={y} points={`58,${y} 58,${y + 70} 560,${y + 250} 560,${y + 180}`} />)}
    </g></g>

    {rotulo('DISEÑO Y COTIZACIÓN', 70, 226)}{rotulo('CONTENIDOS Y REDES', 70, 398)}{rotulo('COMPRAS Y TALLER', 70, 538)}
    {rotulo('COMERCIAL', 450, 263, 'middle')}{rotulo('MERCADO', 450, 645, 'middle')}{rotulo('DIRECCIÓN', 770, 278, 'middle')}
    {rotulo('DESCANSO', 1010, 395, 'middle')}{rotulo('SALA DE REUNIONES', 960, 755, 'middle')}

    {/* Living: alfombra, sillón en L, mesa ratona y sillón individual */}
    <rect x="945" y="125" width="140" height="215" rx="12" fill="#dccfb9" />
    <g filter="url(#ofiSombra)">
      <rect x="955" y="62" width="182" height="50" rx="10" fill="#dcd7cf" stroke="#c4bdb2" />
      <rect x="1093" y="62" width="44" height="242" rx="10" fill="#dcd7cf" stroke="#c4bdb2" />
      <rect x="955" y="62" width="182" height="12" rx="6" fill="#cbc4b9" /><rect x="1125" y="62" width="12" height="242" rx="6" fill="#cbc4b9" />
      {[1020, 1075].map(x => <line key={x} x1={x} y1="76" x2={x} y2="110" stroke="#c4bdb2" />)}
      {[190, 250].map(y => <line key={y} x1="1095" y1={y} x2="1124" y2={y} stroke="#c4bdb2" />)}
      <g transform="translate(972 322) rotate(-153)"><rect x="-20" y="-18" width="40" height="38" rx="10" fill="#dcd7cf" stroke="#c4bdb2" /><rect x="-20" y="12" width="40" height="10" rx="5" fill="#cbc4b9" /></g>
      <ellipse cx="1015" cy="215" rx="38" ry="26" fill="#c9a27a" stroke="#a98458" />
      <rect x="1000" y="205" width="18" height="13" rx="1" fill="#f3efe6" transform="rotate(12 1009 211)" /><circle cx="1032" cy="222" r="4" fill="#fff" stroke="#bbb" />
      <circle cx="958" cy="275" r="11" fill="#c9a27a" stroke="#a98458" /><circle cx="958" cy="275" r="5" fill="#fff4cf" />
    </g>

    {/* Sala de reuniones: mesa, sillas y pantalla */}
    <g filter="url(#ofiSombra)">
      <rect x="880" y="580" width="200" height="80" rx="8" fill="#e9e3d8" stroke="#cbbfa9" />
      {SILLAS_SALA.map(([x, y, f], i) => <Silla key={i} x={x} y={y} f={f} />)}
      <rect x="1158" y="575" width="9" height="90" rx="2" fill="#1d1f23" /><rect x="1156" y="580" width="2" height="80" fill="#5ec8ff" opacity=".6" />
    </g>

    {/* Bancos compartidos con separador y plantitas */}
    <g filter="url(#ofiSombra)">
      {[124, 309].map(y => <g key={y}>
        <rect x="318" y={y} width="264" height="82" rx="4" fill="#f8f5ef" stroke="#d5ccbe" />
        <rect x="318" y={y + 38} width="264" height="6" fill="#e6e0d6" stroke="#cfc6b8" />
        <rect x="438" y={y + 33} width="24" height="16" rx="2" fill="#eae4da" stroke="#cfc6b8" />
      </g>)}
    </g>
    {[124, 309].map(y => [335, 450, 565].map(x => <Planta key={x + '-' + y} x={x} y={y + 41} t={0.42} />))}

    {/* Paneles bajos y paredes */}
    <g filter="url(#ofiSombra)">
      {panel(58, 236, 165, 8, 1)}{panel(58, 404, 165, 8, 2)}{panel(58, 512, 165, 8, 3)}
      {panel(652, 58, 8, 190, 4)}{panel(884, 58, 8, 240, 5)}{panel(800, 290, 92, 8, 6)}
      {panel(912, 58, 8, 200, 7)}{panel(330, 588, 8, 40, 8)}
      <rect x="805" y="470" width="375" height="10" fill="#f4f1ec" stroke="#d2c9bb" />
      <rect x="740" y="470" width="12" height="10" fill="#f4f1ec" stroke="#d2c9bb" />
      <rect x="740" y="470" width="10" height="310" fill="#f4f1ec" stroke="#d2c9bb" />
    </g>
    <path d="M752 480 A50 50 0 0 1 802 530" fill="none" stroke="#cfc6b8" strokeDasharray="4 4" />

    <Biblioteca x={836} y={72} w={40} h={168} /><Biblioteca x={70} y={686} w={150} h={34} /><Biblioteca x={394} y={594} w={112} h={30} />
    <g filter="url(#ofiSombra)">
      <circle cx="630" cy="520" r="11" fill="#e2edf5" stroke="#b9c9d4" /><circle cx="630" cy="520" r="5" fill="#9fc2dc" />
      <rect x="622" y="588" width="38" height="28" rx="3" fill="#ebe8e3" stroke="#c9c3ba" /><rect x="626" y="592" width="30" height="7" fill="#3a3d42" />
    </g>
    {[[232, 72, 1], [632, 112, 1.1], [690, 258, 1], [1125, 358, 1.2], [1145, 505, 1.1], [1145, 748, 1.1], [772, 752, 1], [85, 465, 1.2], [700, 728, 1.2], [240, 748, 1], [935, 278, 0.9]]
      .map(([x, y, t]) => <g key={x + '-' + y} filter="url(#ofiSombra)"><Planta x={x} y={y} t={t} /></g>)}

    {/* Ventanales con la ciudad y paredes exteriores */}
    <Ventanal x={20} y={20} w={1160} h={38} eje="h" />
    <Ventanal x={20} y={58} w={38} h={722} eje="i" />
    <Ventanal x={1142} y={58} w={38} h={412} eje="d" />
    <rect x="20" y="57" width="1160" height="3" fill="#d9d3c8" /><rect x="57" y="58" width="3" height="722" fill="#d9d3c8" /><rect x="1140" y="58" width="3" height="412" fill="#d9d3c8" />
    <rect x="1170" y="470" width="10" height="310" fill="#e9e5de" stroke="#cfc7ba" />
    <rect x="20" y="770" width="540" height="10" fill="#e9e5de" stroke="#cfc7ba" /><rect x="640" y="770" width="540" height="10" fill="#e9e5de" stroke="#cfc7ba" />
    <line x1="560" y1="771" x2="560" y2="705" stroke="#c9bfb0" strokeWidth="4" strokeLinecap="round" />
    <path d="M560 705 A66 66 0 0 1 626 771" fill="none" stroke="#cfc6b8" strokeDasharray="4 4" />
  </g>
})

const CSS = `
.ofi .ofi-p{cursor:pointer;outline:none}
.ofi .ofi-p:focus-visible .pill{stroke:#2f6fed;stroke-width:2.5}
.ofi .ofi-piernas,.ofi .ofi-ind,.ofi .ofi-puntos,.ofi .ofi-alerta{display:none}
.ofi .ofi-camina .ofi-piernas,.ofi .ofi-espera .ofi-ind-e,.ofi .ofi-trabado .ofi-ind-t,.ofi .ofi-tipea .ofi-puntos,.ofi .ofi-trabado .ofi-alerta{display:inline}
.ofi .ofi-camina .ofi-ind,.ofi .ofi-camina .ofi-puntos,.ofi .ofi-camina .ofi-alerta{display:none}
.ofi .ofi-brazos{transition:transform .4s}
.ofi .ofi-camina .ofi-brazos{transform:translateY(14px)}
.ofi .ofi-libre .ofi-brazos{transform:translateY(8px)}
.ofi .ofi-cab,.ofi .ofi-pulso{transform-box:fill-box;transform-origin:center}
.ofi .ofi-tipea .ofi-bi{animation:ofiTec .22s ease-in-out infinite alternate}
.ofi .ofi-tipea .ofi-bd{animation:ofiTec .22s ease-in-out .11s infinite alternate}
.ofi .ofi-tipea .ofi-cab{animation:ofiCab 3s ease-in-out infinite}
.ofi .ofi-libre .ofi-cab{animation:ofiMira 7s ease-in-out infinite}
.ofi .ofi-trabado .ofi-cab{animation:ofiNo 1.4s ease-in-out infinite}
.ofi .ofi-pulso{animation:ofiPulso 1.8s ease-out infinite}
.ofi .ofi-camina .ofi-cab{animation:none}
.ofi .ofi-camina .ofi-pi,.ofi .ofi-camina .ofi-bd{animation:ofiPaso .38s ease-in-out infinite alternate}
.ofi .ofi-camina .ofi-pd,.ofi .ofi-camina .ofi-bi{animation:ofiPaso .38s ease-in-out infinite alternate-reverse}
.ofi .ofi-pant-trabajando{animation:ofiPant 1.6s steps(2) infinite}
.ofi .ofi-pant-trabado{animation:ofiPant .7s steps(2) infinite}
.ofi .ofi-puntos circle{animation:ofiPunto 1.1s ease-in-out infinite}
@keyframes ofiTec{to{transform:translateY(-2.5px)}}
@keyframes ofiCab{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
@keyframes ofiMira{0%,100%{transform:rotate(-25deg)}50%{transform:rotate(25deg)}}
@keyframes ofiNo{0%,100%{transform:rotate(0)}25%{transform:rotate(-18deg)}75%{transform:rotate(18deg)}}
@keyframes ofiPulso{from{transform:scale(.8);opacity:.9}to{transform:scale(1.6);opacity:0}}
@keyframes ofiPaso{from{transform:translateY(-5px)}to{transform:translateY(5px)}}
@keyframes ofiPant{50%{opacity:.55}}
@keyframes ofiPunto{0%,100%{opacity:.25}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){.ofi *{animation:none!important;transition:none!important}}
`
