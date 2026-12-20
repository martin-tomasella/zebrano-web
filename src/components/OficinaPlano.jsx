import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AREAS, COLOR_ESTADO } from '../lib/oficina'

// Oficina virtual de agentes — perspectiva isométrica elevada (20/12/2026, reemplaza la planta cenital):
// cámara alta a 3/4 (≈36°), piso claro, ventanales curvos con la ciudad, paneles, escritorios y bancos compartidos con volumen,
// bibliotecas con carpetas, plantas, sala de reuniones y living. Las personas están dibujadas en SVG (articuladas: muslo, pierna,
// brazo, antebrazo, cabeza) y se mueven según su estado real de oficina_estado(): trabajando = tipea; esperando = levanta la mano;
// trabado = se agarra la cabeza; libre = se levanta y camina al living (o a la sala de reuniones si trabajó en las últimas 24 h).
// La lógica de puestos y caminos está en coordenadas de planta (1200 × 800) y todo se proyecta con una matriz fija P().
// SVG puro, sin librerías ni imágenes. Respeta prefers-reduced-motion y se pausa con la pestaña oculta.

// Proyección: x de la planta baja a la derecha, y baja a la izquierda, z sube. Cámara a ≈36° sobre el piso.
const C = 0.7071, S = 0.42, V = 0.805
const P = (x, y, z = 0) => [(x - y) * C, (x + y) * S - z * V]
const pts = (...ps) => ps.map(p => P(...p).map(n => n.toFixed(1)).join(',')).join(' ')
const VB = { x: -575, y: -150, w: 1430, h: 1000 }
const CY = 445, VEL = 120, LEVANTA = 0.7, K = 1.12 // CY: pasillo central; VEL: unidades por segundo; LEVANTA: segundos para pararse; K: escala de las personas
const TXT = { trabajando: 'trabajando', esperando: 'esperando tu aprobación', trabado: 'trabado', libre: 'sin tareas' }
const MODO = { trabajando: 'tipea', esperando: 'espera', trabado: 'trabado', libre: 'libre' }
const PIEL = ['#e9c4a3', '#c99a74', '#a8754f', '#f1d2b8', '#7d5238']
const PELO = ['#2a2420', '#5a4030', '#16130f', '#8c6a4a', '#3d3a38']
const CAMISA = ['#f6f5f1', '#dfe8f1', '#ece6dc', '#e6eaee', '#f3e7e1', '#ffffff']
const PANT = ['#2d3340', '#3b3f46', '#5a5348', '#22262e', '#4a4f5a']
const FUENTE = "'Instrument Sans', Inter, system-ui, sans-serif"

const rot = ([x, y], f) => { const a = f * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c] }
const hacia = (x0, y0, x1, y1) => Math.atan2(x1 - x0, -(y1 - y0)) * 180 / Math.PI
const rnd = i => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x) }
const tono = (hex, f) => { const n = parseInt(hex.slice(1), 16); return `rgb(${Math.round((n >> 16) * f)} ${Math.round((n >> 8 & 255) * f)} ${Math.round((n & 255) * f)})` }
const hash = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

// Puestos: silla en (x, y) mirando a f grados (0 = arriba en la planta). salida = camino desde el puesto hasta el pasillo central.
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
// Recuadros de la planta para la cámara por área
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
// Hacia dónde mira en pantalla: de espaldas (se aleja de la cámara) y espejado (mira a la izquierda).
const orientar = f => { const [vx, vy] = rot([0, -1], f); return { atras: vx + vy < -0.01, espejo: vx - vy < -0.01 } }
const bisecar = (D, d) => { let a = 0, b = D.length; while (a < b) { const m = (a + b) >> 1; if (D[m] <= d) a = m + 1; else b = m } return a }

// resaltar: Set de slugs a destacar (el resto se atenúa) o null; elegido: el agente con el panel abierto (anillo, sin moverlo).
function OficinaPlano({ datos, vista, seguir, onSelect, alto, resaltar, elegido }) {
  const agentes = useMemo(() => datos?.agentes || [], [datos])
  const plan = useMemo(() => armar(agentes), [agentes])
  const pases = useMemo(() => (datos?.pases || []).slice(0, 3).map((ps, k) => {
    const de = plan.escritorio[ps.de], a = plan.escritorio[ps.a], ag = agentes.find(x => x.slug === ps.de), dest = agentes.find(x => x.slug === ps.a)
    if (!de || !a || !ag) return null
    const r = [[de.x, de.y], ...ruta(de, a)]
    return { k, ag, texto: `${ag.nombre} → ${dest?.nombre}`, r, L: largo(r) }
  }).filter(Boolean), [datos, plan, agentes])
  const fuera = useMemo(() => new Set(plan.ordenados.filter(a => plan.destino[a.slug].key !== 'p').map(a => a.slug)), [plan])
  // Muebles ordenados por profundidad (x + y de la planta): lo de atrás se pinta primero.
  const muebles = useMemo(() => {
    const it = [...FIJOS]
    TODOS.forEach((s, i) => { const o = plan.ocupa.get(s); it.push(...itemsPuesto(s, i, o && !fuera.has(o.a.slug) ? o.a.estado : null, !!o)) })
    BANCOS.forEach(([x0, x1, y0], i) => {
      const suyos = TODOS.filter(s => s.banco && s.x >= x0 && s.x < x1 && Math.abs(s.y - (y0 + 41)) < 100).map(s => { const o = plan.ocupa.get(s); return { s, estado: o && !fuera.has(o.a.slug) ? o.a.estado : null, ocupado: !!o } })
      it.push({ k: 'banco' + i, d: (x0 + x1) / 2 + y0 + 41, el: <Banco key={'banco' + i} x0={x0} x1={x1} y0={y0} puestos={suyos} /> })
    })
    it.sort((a, b) => a.d - b.d)
    return { it, D: it.map(x => x.d) }
  }, [plan, fuera])

  const refs = useRef({ cuerpo: {}, tag: {}, pase: {} }), cam = useRef(null), svgRef = useRef(null)
  const st = useRef({ est: {}, cam: { x: VB.x + VB.w / 2, y: VB.y + VB.h / 2, k: 1 }, ppu: 0.5, ls: 1, quieto: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches })
  const [, setOrden] = useState(0)

  const aplicar = (slug, e, dt) => {
    const c = refs.current.cuerpo[slug], t = refs.current.tag[slug]; if (!c) return
    const s = st.current, camina = e.ruta.length > 0 && e.espera <= 0, pie = e.ruta.length > 0 && e.espera <= LEVANTA
    const { atras, espejo } = orientar(e.rt), [sx, sy] = P(e.x, e.y)
    const hy = (pie ? 116 : 94) * K
    e.hy = e.hy == null || s.quieto ? hy : e.hy + (hy - e.hy) * Math.min(1, dt * 5)
    c.setAttribute('transform', `translate(${sx.toFixed(1)} ${sy.toFixed(1)}) scale(${espejo ? -K : K} ${K})`)
    t?.setAttribute('transform', `translate(${sx.toFixed(1)} ${(sy - e.hy).toFixed(1)}) scale(${s.ls.toFixed(2)})`)
    // Contra el DOM y no contra un caché: React reescribe className cuando cambia el estado.
    if (c.classList.contains('ofi-camina') !== camina) c.classList.toggle('ofi-camina', camina)
    if (t && t.classList.contains('ofi-camina') !== camina) t.classList.toggle('ofi-camina', camina)
    if (c.classList.contains('ofi-pie') !== pie) c.classList.toggle('ofi-pie', pie)
    if (c.classList.contains('ofi-atras') !== atras) c.classList.toggle('ofi-atras', atras)
  }

  // Cada vez que llegan datos: a cada agente se le asigna su destino y, si cambió, una ruta por el pasillo.
  useLayoutEffect(() => {
    const s = st.current, vivos = new Set()
    plan.ordenados.forEach((a, i) => {
      vivos.add(a.slug)
      const B = plan.destino[a.slug], key = B.key, e = s.est[a.slug]
      if (!e) {
        const A = plan.escritorio[a.slug]
        const n = s.est[a.slug] = { x: A.x, y: A.y, rt: A.f, key: 'p', lugar: A, ruta: [], espera: 0 }
        if (key !== 'p') { n.ruta = ruta(A, B); n.espera = 1.2 + i * 0.5; n.key = key; n.lugar = B }
      } else if (e.key !== key) {
        const sentado = !e.ruta.length
        e.ruta = sentado ? ruta(e.lugar, B) : [[e.x, CY], ...[...B.salida].reverse(), [B.x, B.y]]
        e.espera = sentado ? LEVANTA + 0.1 : 0; e.key = key; e.lugar = B
      } else e.lugar = B
      const e2 = s.est[a.slug]
      if (s.quieto) { e2.x = B.x; e2.y = B.y; e2.rt = B.f; e2.ruta = []; e2.espera = 0 }
      e2.idx = bisecar(muebles.D, e2.x + e2.y)
      aplicar(a.slug, e2, 0)
    })
    Object.keys(s.est).forEach(k => { if (!vivos.has(k)) delete s.est[k] })
    s.D = muebles.D
  }, [plan, muebles])

  useEffect(() => { st.current.vista = vista; st.current.seguir = seguir }, [vista, seguir])
  useEffect(() => { st.current.pases = pases }, [pases])

  // Escala de los carteles: que el nombre se lea (≈11 px) aunque la escena se achique en pantallas chicas.
  useEffect(() => {
    const el = svgRef.current; if (!el || !window.ResizeObserver) return
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width) st.current.ppu = Math.min(r.width / VB.w, (r.height || r.width) / VB.h) })
    ro.observe(el); return () => ro.disconnect()
  }, [])

  // Bucle de animación: caminar, pases, cámara y orden de pintado. Se detiene con la pestaña oculta.
  useEffect(() => {
    let raf = 0, prev = performance.now()
    const paso = now => {
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now
      const s = st.current, c = s.cam
      s.ls = Math.max(1, Math.min(1.9, 11 / (15 * s.ppu * c.k)))
      let cambio = false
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
        if (s.D) { const i = bisecar(s.D, e.x + e.y); if (i !== e.idx) { e.idx = i; cambio = true } }
        aplicar(slug, e, dt)
      }
      if (cambio) setOrden(n => n + 1)
      for (const p of s.pases || []) {
        const el = refs.current.pase[p.k]; if (!el) continue
        const ciclo = p.L / VEL + 2.5, d = s.quieto ? p.L / 2 : ((now / 1000 + p.k * 4) % ciclo) * VEL
        el.style.display = d <= p.L ? '' : 'none'
        const [x, y, r] = enRuta(p.r, d), { atras, espejo } = orientar(r), [sx, sy] = P(x, y)
        el.setAttribute('transform', `translate(${sx.toFixed(1)} ${sy.toFixed(1)})`)
        el.firstChild.setAttribute('transform', `scale(${espejo ? -K : K} ${K})`)
        el.firstChild.classList.toggle('ofi-atras', atras)
        el.lastChild.setAttribute('transform', `translate(0 ${-116 * K}) scale(${s.ls.toFixed(2)})`)
      }
      // Cámara: plano general, un área o seguir a un agente
      let obj = { x: VB.x + VB.w / 2, y: VB.y + VB.h / 2, k: 1 }
      const z = ZONAS[s.vista], e = s.est[s.seguir]
      if (e) { const [x, y] = P(e.x, e.y, 60); obj = { x, y, k: 2.2 } }
      else if (z) {
        const q = [[z[0], z[1]], [z[0] + z[2], z[1]], [z[0], z[1] + z[3]], [z[0] + z[2], z[1] + z[3]]].flatMap(([x, y]) => [P(x, y, 0), P(x, y, 110)])
        const xs = q.map(p => p[0]), ys = q.map(p => p[1]), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys)
        obj = { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min(3, Math.min(VB.w / bw, VB.h / bh) * 0.9) }
      }
      const u = s.quieto ? 1 : Math.min(1, dt * 4)
      c.k += (obj.k - c.k) * u; c.x += (obj.x - c.x) * u; c.y += (obj.y - c.y) * u
      const mx = VB.w / 2 / c.k, my = VB.h / 2 / c.k
      const cx = Math.min(VB.x + VB.w - mx, Math.max(VB.x + mx, c.x)), cy = Math.min(VB.y + VB.h - my, Math.max(VB.y + my, c.y))
      cam.current?.setAttribute('transform', `translate(${(VB.x + VB.w / 2 - cx * c.k).toFixed(1)} ${(VB.y + VB.h / 2 - cy * c.k).toFixed(1)}) scale(${c.k.toFixed(3)})`)
      raf = requestAnimationFrame(paso)
    }
    const visib = () => {
      cancelAnimationFrame(raf)
      svgRef.current?.classList.toggle('ofi-pausa', document.hidden)
      if (!document.hidden) { prev = performance.now(); raf = requestAnimationFrame(paso) }
    }
    raf = requestAnimationFrame(paso)
    document.addEventListener('visibilitychange', visib)
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', visib) }
  }, [])

  // En celular la escena se desplaza de costado: arranca centrada.
  const centrar = el => { if (el && !el.dataset.centrado) { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; el.dataset.centrado = '1' } }
  const elegir = slug => onSelect?.(slug)
  const marca = slug => (resaltar && !resaltar.has(slug) ? ' ofi-tenue' : '') + (elegido === slug ? ' ofi-elegido' : '')
  const tecla = slug => ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); elegir(slug) } }

  // Personas intercaladas entre los muebles según su profundidad actual.
  const grupos = muebles.it.map(() => [])
  grupos.push([])
  plan.ordenados.forEach((a, i) => {
    const e = st.current.est[a.slug], A = plan.escritorio[a.slug]
    const idx = e?.idx ?? bisecar(muebles.D, A.x + A.y)
    const lugar = plan.destino[a.slug].key[0]
    grupos[idx].push(<g key={'p-' + a.slug} ref={el => { refs.current.cuerpo[a.slug] = el }}
      className={`ofi-p ofi-${MODO[a.estado] || 'libre'}${lugar === 's' ? ' ofi-sala' : lugar === 'l' ? ' ofi-living' : ''}${marca(a.slug)}`}
      role="button" tabIndex={0} aria-label={`${a.nombre}, ${a.puesto || ''}: ${TXT[a.estado] || a.estado}${a.pendientes ? `, ${a.pendientes} por aprobar` : ''}`}
      onClick={() => elegir(a.slug)} onKeyDown={tecla(a.slug)}>
      <title>{`${a.nombre} · ${TXT[a.estado] || a.estado}`}</title>
      <Persona h={hash(a.slug) + i} acento={a.color} />
    </g>)
  })
  const escena = []
  muebles.it.forEach((m, i) => { escena.push(...grupos[i], m.el) })
  escena.push(...grupos[muebles.it.length])

  const svg = <svg ref={svgRef} viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} preserveAspectRatio="xMidYMid meet" className="ofi" role="img"
    aria-label="Oficina de agentes de Zebrano en perspectiva. Tocá a una persona para ver su bandeja."
    style={alto ? { width: '100%', height: '100%', display: 'block' } : { width: '100%', minWidth: 760, display: 'block' }}>
    <style>{CSS}</style>
    <Defs />
    <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="url(#ofiFondo)" />
    <g ref={cam}>
      <Fondo />
      {escena}
      {pases.map(p => <g key={'w' + p.k} ref={el => { refs.current.pase[p.k] = el }} style={{ pointerEvents: 'none' }}>
        <g className="ofi-p ofi-camina ofi-pie"><Persona h={hash(p.ag.slug) + 1} acento={p.ag.color} carpeta /></g>
        <g><Cartel nombre={p.texto} punto="#e0218a" /></g>
      </g>)}
      {TODOS.map((s, i) => { const o = plan.ocupa.get(s); if (!o) return null; return <Numero key={i} p={lugarNumero(s)} n={o.numero} /> })}
      <Numero p={P(MESA[0], MESA[1], 60)} n={plan.n + 1} />
      <Numero p={P(RATONA[0], RATONA[1], 28)} n={plan.n + 2} />
      {plan.ordenados.map(a => <g key={a.slug} ref={el => { refs.current.tag[a.slug] = el }} className={`ofi-p ofi-${MODO[a.estado] || 'libre'}${marca(a.slug)}`} onClick={() => elegir(a.slug)} aria-hidden="true">
        <Cartel nombre={a.nombre} punto={COLOR_ESTADO[a.estado]} badge={a.pendientes || 0} />
      </g>)}
    </g>
  </svg>

  return alto
    ? <div style={{ height: alto, borderRadius: 16, overflow: 'hidden', background: '#2a2622', border: '1px solid var(--z-border)' }}>{svg}</div>
    : <div ref={centrar} style={{ borderRadius: 16, overflowX: 'auto', background: '#2a2622', border: '1px solid var(--z-border)' }}>{svg}</div>
}

/* ───────────── Personas ───────────── */

// Persona articulada dibujada en pantalla con el origen en el piso, bajo la cadera. Dos vistas: de frente (mira abajo a la derecha)
// y de espaldas (mira arriba a la derecha); se espeja para las otras dos direcciones. La pose la decide el CSS según las clases.
const Persona = memo(function Persona({ h, acento, carpeta }) {
  const r = k => (h >>> k) % 997
  const piel = PIEL[r(0) % PIEL.length], pelo = PELO[r(3) % PELO.length], peinado = ['corto', 'largo', 'recogido', 'corto', 'largo'][r(5) % 5]
  const camisa = CAMISA[r(7) % CAMISA.length], pant = PANT[r(9) % PANT.length], blusa = peinado !== 'corto'
  const v = { piel, pelo, peinado, camisa, pant, blusa, acento, carpeta }
  return <g>
    <ellipse cx="2" rx="15" ry="6.5" fill="rgb(70 50 30 / .18)" />
    <ellipse className="ofi-ind ofi-ind-e ofi-pulso" rx="22" ry="11" fill="none" stroke="#f2b01e" strokeWidth="3" />
    <ellipse className="ofi-ind ofi-ind-t ofi-pulso" rx="22" ry="11" fill="none" stroke="#e5484d" strokeWidth="3" />
    <ellipse className="ofi-ind-s" rx="27" ry="13.5" fill="rgb(13 118 101 / .14)" stroke="#0d7665" strokeWidth="3.5" />
    <Vista frente {...v} />
    <Vista {...v} />
  </g>
})

function Pierna({ n, x, y, c }) {
  return <g transform={`translate(${x} ${y})`}><g className={'mu mu' + n}>
    <line y2="25" stroke={c} strokeWidth="8.5" strokeLinecap="round" />
    <g transform="translate(0 25)"><g className={'pa pa' + n}>
      <line y2="23" stroke={c} strokeWidth="7" strokeLinecap="round" />
      <path d="M-3.5 22 Q-3.5 27.5 2 27.5 L7.5 27.5 Q9 27.5 8 25 Q6 22.5 3 22 Z" fill="#1f1d1c" />
    </g></g>
  </g></g>
}

function Brazo({ n, x, y, manga, piel, corta, carpeta }) {
  return <g transform={`translate(${x} ${y})`}><g className={'ua ua' + n}>
    <line y2="19" stroke={manga} strokeWidth="6.8" strokeLinecap="round" />
    <g transform="translate(0 19)"><g className={'fa fa' + n}>
      <line y2="15" stroke={corta ? piel : manga} strokeWidth="5.6" strokeLinecap="round" />
      <circle cy="17.5" r="3.1" fill={piel} />
      {carpeta && <rect x="-3" y="13" width="12" height="15" rx="1.5" fill="#e0218a" stroke="#a0175f" strokeWidth=".8" />}
    </g></g>
  </g></g>
}

function Vista({ frente, piel, pelo, peinado, camisa, pant, blusa, acento, carpeta }) {
  const sombraPiel = tono(piel, 0.82), borde = tono(camisa, 0.8)
  const brazo = (n, x) => <Brazo n={n} x={x} y={-89} manga={camisa} piel={piel} corta={blusa} carpeta={carpeta && n === 1} />
  const cadera = <path d="M-10 -61 L10 -61 L10.5 -50 Q0 -45 -10.5 -50 Z" fill={pant} />
  const torso = <g>
    <path d="M-12 -87 Q-11.5 -93.5 -5 -93.5 L5 -93.5 Q11.5 -93.5 12 -87 L10.5 -57 Q0 -53 -10.5 -57 Z" fill={camisa} stroke={borde} strokeWidth=".8" />
    <path d="M6 -92 Q11.5 -92 12 -87 L10.5 -57 Q8 -55.5 5 -55" fill="rgb(60 45 30 / .10)" />
  </g>
  const pelo2 = tono(pelo, 1.35)
  if (frente) return <g className="vf"><g className="cuerpo">
    {brazo(2, 10)}
    {peinado === 'largo' && <path d="M-6 -108 C-12 -100 -11.5 -88 -8 -80 L1 -81 C-1.5 -88 -2 -96 -1 -103 Z" fill={pelo} />}
    <Pierna n={2} x={4.5} y={-52} c={pant} /><Pierna n={1} x={-4.5} y={-52} c={pant} />
    {cadera}{torso}
    {blusa ? <path d="M-4 -93.5 Q1 -87 6 -93.5" fill="none" stroke={borde} strokeWidth="1" />
      : <><path d="M-4.5 -93.5 L1 -86 L6.5 -93.5" fill="none" stroke={borde} strokeWidth="1.1" /><line x1="1" y1="-86" x2="0.5" y2="-58" stroke={borde} strokeWidth=".6" /></>}
    <rect x="-6.5" y="-80" width="4.5" height="6" rx="1" fill={acento} /><line x1="-4.2" y1="-80" x2="-3" y2="-92" stroke={acento} strokeWidth=".9" />
    <g transform="translate(0.5 -92)"><g className="cab">
      <rect x="-2.6" y="-6" width="5.2" height="7" rx="2" fill={sombraPiel} />
      <ellipse cx="1.2" cy="-12.5" rx="6.8" ry="7.8" fill={piel} />
      <path d={peinado === 'corto' ? 'M-5.8 -11 C-7.8 -21.5 6.8 -24 8.4 -15.5 C6 -17.8 2 -17.6 0 -15.2 C-1.6 -13 -2.2 -9.5 -4.4 -7.2 Z'
        : 'M-6.2 -9 C-8.6 -22.5 8.2 -25 8.6 -14 C6.5 -18.5 1.5 -18 -0.5 -15.5 C-2 -13 -2.4 -8 -4.2 -4.5 Z'} fill={pelo} />
      <path d="M-3 -19.5 Q1 -21.5 5 -19.2" fill="none" stroke={pelo2} strokeWidth="1" opacity=".7" />
      {peinado === 'recogido' && <circle cx="-6" cy="-18" r="3.8" fill={pelo} />}
      <ellipse cx="-3.2" cy="-11.5" rx="1.4" ry="2.1" fill={sombraPiel} />
      <circle cx="3.6" cy="-12.6" r=".9" fill="#2a211b" /><circle cx="7" cy="-12.4" r=".85" fill="#2a211b" />
      <path d="M4.6 -8.6 Q6 -8 7.2 -8.7" fill="none" stroke="#9a5a45" strokeWidth=".8" strokeLinecap="round" />
    </g></g>
    {brazo(1, -10)}
  </g></g>
  return <g className="vb"><g className="cuerpo">
    {brazo(1, -10)}{brazo(2, 10)}
    <Pierna n={2} x={4.5} y={-52} c={pant} /><Pierna n={1} x={-4.5} y={-52} c={pant} />
    {cadera}{torso}
    <line x1="0" y1="-92" x2="0" y2="-58" stroke={borde} strokeWidth=".5" opacity=".6" />
    <g transform="translate(0 -92)"><g className="cab">
      <rect x="-2.8" y="-6" width="5.6" height="7" rx="2" fill={sombraPiel} />
      <ellipse cy="-12.5" rx="7.1" ry="7.9" fill={pelo} />
      <ellipse cx="6.6" cy="-11" rx="1.3" ry="2" fill={sombraPiel} />
      <path d="M-4 -18 Q0 -20.5 4 -18.5" fill="none" stroke={pelo2} strokeWidth="1.2" opacity=".7" />
      {peinado === 'recogido' && <circle cy="-8.5" r="3.6" fill={pelo} />}
    </g></g>
    {peinado === 'largo' && <path d="M-6.5 -103 C-8 -96 -7.5 -88 -6 -80 L6 -80 C7.5 -88 8 -96 6.5 -103 Z" fill={pelo} />}
  </g></g>
}

// Cartel con el estado, el nombre y lo que espera aprobación. No gira con la persona.
function Cartel({ nombre, punto, badge = 0 }) {
  // El ancho del nombre se mide en el navegador; la estimación sirve solo para el primer cuadro.
  const txt = useRef(null), [nw, setNw] = useState(nombre.length * 9)
  useLayoutEffect(() => { const w = txt.current?.getComputedTextLength?.(); if (w) setNw(w) }, [nombre])
  const bw = badge ? 12 + String(badge).length * 8.5 : 0, tot = 32 + nw + (badge ? bw + 6 : 0), x0 = -tot / 2, y0 = -30
  return <g className="ofi-tag" style={{ fontFamily: FUENTE }}>
    <rect className="pill" x={x0} y={y0} width={tot} height="24" rx="12" fill="rgb(255 255 255 / .95)" stroke="#d9cfc0" filter="url(#ofiSombraS)" />
    <circle cx={x0 + 13} cy={y0 + 12} r="5" fill={punto} />
    <text ref={txt} x={x0 + 23} y={y0 + 17} fontSize="15" fontWeight="600" fill="#2c261f">{nombre}</text>
    {badge > 0 && <><rect x={x0 + tot - bw - 4} y={y0 + 4} width={bw} height="16" rx="8" fill="#f2b01e" />
      <text x={x0 + tot - bw / 2 - 4} y={y0 + 16.5} fontSize="12.5" fontWeight="700" fill="#2a1d00" textAnchor="middle">{badge}</text></>}
    <path d={`M-5 ${y0 + 24} L0 ${y0 + 30} L5 ${y0 + 24} Z`} fill="rgb(255 255 255 / .95)" />
    <g className="ofi-puntos" transform={`translate(${x0 + tot + 4} ${y0 + 4})`}>
      <rect width="28" height="16" rx="8" fill="#fff" stroke="#d9cfc0" />
      {[8, 14, 20].map((cx, i) => <circle key={cx} cx={cx} cy="8" r="2.2" fill="#2fbf71" style={{ animationDelay: `${i * 0.18}s` }} />)}
    </g>
    <g className="ofi-alerta" transform={`translate(${x0 + tot + 13} ${y0 + 12})`}>
      <circle r="9" fill="#e5484d" /><text y="4.5" fontSize="13" fontWeight="800" fill="#fff" textAnchor="middle">!</text>
    </g>
  </g>
}

function Numero({ p: [x, y], n }) {
  return <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} filter="url(#ofiSombraS)" style={{ pointerEvents: 'none' }}>
    <ellipse rx="15" ry="13" fill="#fbf8f3" stroke="#c9bda9" strokeWidth="1.5" />
    <text y="6" fontSize="17" fontFamily="Georgia, 'Times New Roman', serif" fill="#4a4035" textAnchor="middle">{n}</text>
  </g>
}

/* ───────────── Muebles (cajas proyectadas) ───────────── */

// Caja de la planta [x0, x1, y0, y1, z0, z1]: se ven la tapa y las caras +x (abajo a la derecha) y +y (abajo a la izquierda).
// pant: qué cara es una pantalla encendida ('x' | 'y'); sombra suave hacia adelante si apoya en el piso.
function Caja({ b: [x0, x1, y0, y1, z0, z1], c, pant, pcol, pcl, sinSombra }) {
  const h = z1 - z0, dx = h * 0.35, dy = h * 0.22
  return <g strokeLinejoin="round" strokeWidth=".7">
    {z0 === 0 && !sinSombra && <polygon points={pts([x0, y0], [x1, y0], [x1 + dx, y0 + dy], [x1 + dx, y1 + dy], [x0 + dx, y1 + dy], [x0, y1])} fill="rgb(95 72 45 / .13)" />}
    <polygon points={pts([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])} fill={pant === 'x' ? pcol : tono(c, 0.8)} className={pant === 'x' ? pcl : undefined} stroke={tono(c, 0.7)} />
    <polygon points={pts([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1])} fill={pant === 'y' ? pcol : tono(c, 0.9)} className={pant === 'y' ? pcl : undefined} stroke={tono(c, 0.72)} />
    <polygon points={pts([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])} fill={c} stroke={tono(c, 0.82)} />
  </g>
}
const centro = b => (b[0] + b[1]) / 2 + (b[2] + b[3]) / 2
const partir = (b, n = 55) => {
  const [x0, x1, y0, y1, z0, z1] = b, lx = x1 - x0, ly = y1 - y0, m = Math.max(1, Math.ceil(Math.max(lx, ly) / n))
  return Array.from({ length: m }, (_, i) => lx >= ly ? [x0 + lx * i / m, x0 + lx * (i + 1) / m, y0, y1, z0, z1] : [x0, x1, y0 + ly * i / m, y0 + ly * (i + 1) / m, z0, z1])
}
let nCaja = 0
const cajas = (b, c, sesgo = 0, n) => partir(b, n).map(p => { const k = 'c' + nCaja++; return { k, d: centro(p) + sesgo, el: <Caja key={k} b={p} c={c} /> } })

// Coordenadas locales de un puesto (silla en el origen mirando a -y) a la planta.
const local = (s, lx, ly) => { const [dx, dy] = rot([lx, ly], s.f); return [s.x + dx, s.y + dy] }
// Círculo numerado sobre el escritorio, del lado donde no tapa la cabeza.
const lugarNumero = s => { const a = P(...local(s, 46, -42), 64), b = P(...local(s, -46, -42), 64), [px] = P(s.x, s.y); return Math.abs(a[0] - px) > Math.abs(b[0] - px) ? a : b }
const cajaLocal = (s, ax, bx, ay, by, z0, z1) => {
  const [p, q] = [local(s, ax, ay), local(s, bx, by)]
  return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), z0, z1]
}
// La pantalla mira hacia la silla (local +y): solo se ve si eso apunta a +x o +y de la planta.
const caraPantalla = f => { const [vx, vy] = rot([0, 1], f); return vx > 0.5 ? 'x' : vy > 0.5 ? 'y' : null }
const PANTALLA = { trabajando: '#7fd3ff', esperando: '#f7c75a', trabado: '#f07b7e' }

function Monitor({ s, estado, ocupado }) {
  const cara = caraPantalla(s.f), luz = PANTALLA[estado] || (ocupado ? '#9fb4c4' : '#5b6168')
  return <g>
    <Caja b={cajaLocal(s, -3, 3, -64, -60, 62, 70)} c="#3a3d43" />
    <Caja b={cajaLocal(s, -22, 22, -64, -61, 70, 98)} c="#2b2e34" pant={cara} pcol={luz} pcl={estado ? `ofi-pant-${estado}` : undefined} />
    <Caja b={cajaLocal(s, -15, 15, -50, -44, 62, 63.5)} c="#e6e2db" />
    <Caja b={cajaLocal(s, 20, 25, -48, -43, 62, 64)} c="#e6e2db" />
    {!ocupado && <Caja b={cajaLocal(s, -36, -18, -52, -40, 62, 62.6)} c="#ffffff" />}
  </g>
}

// Escritorio individual (con paneles laterales, monitor, taza y plantita) + silla. Devuelve piezas con su profundidad.
function itemsPuesto(s, i, estado, ocupado) {
  const it = silla(s, 'q' + i)
  if (s.banco) return it
  const tapa = cajaLocal(s, -56, 56, -72, -28, 58, 62)
  it.push({ k: 'e' + i, d: centro(tapa), el: <g key={'e' + i}>
    <Caja b={cajaLocal(s, -56, -52, -72, -28, 0, 58)} c="#efebe4" />
    <Caja b={cajaLocal(s, -52, 52, -72, -68, 14, 58)} c="#efebe4" sinSombra />
    <Caja b={cajaLocal(s, 52, 56, -72, -28, 0, 58)} c="#efebe4" />
    <Caja b={tapa} c="#fbf9f5" />
    <Caja b={cajaLocal(s, -44, -38, -54, -48, 62, 69)} c="#ffffff" />
    <Monitor s={s} estado={estado} ocupado={ocupado} />
    <Planta x={local(s, 44, -60)[0]} y={local(s, 44, -60)[1]} z={62} t={0.5} i={i} />
  </g> })
  return it
}

// Silla de oficina: asiento con pie de cinco rayos (se pinta antes que la persona) y respaldo (según hacia dónde mire).
function silla(s, k) {
  const asiento = cajaLocal(s, -15, 15, -14, 14, 36, 42), resp = cajaLocal(s, -14, 14, 13, 18, 44, 70)
  const [cx, cy] = [s.x, s.y], base = P(cx, cy, 4), col = P(cx, cy, 36)
  return [
    { k: k + 'a', d: cx + cy - 25, el: <g key={k + 'a'}>
      <ellipse cx={P(cx, cy)[0] + 4} cy={P(cx, cy)[1] + 3} rx="20" ry="9" fill="rgb(95 72 45 / .14)" />
      {[0, 72, 144, 216, 288].map(a => { const [dx, dy] = rot([0, -17], a + 20), q = P(cx + dx, cy + dy, 2); return <g key={a}><line x1={base[0]} y1={base[1]} x2={q[0]} y2={q[1]} stroke="#2a2c30" strokeWidth="2.6" strokeLinecap="round" /><circle cx={q[0]} cy={q[1] + 1.5} r="2" fill="#1c1d20" /></g> })}
      <line x1={base[0]} y1={base[1]} x2={col[0]} y2={col[1]} stroke="#3a3c41" strokeWidth="3.2" />
      <Caja b={asiento} c="#3a3d43" />
    </g> },
    { k: k + 'b', d: centro(resp), el: <g key={k + 'b'}>
      <line x1={P(...local(s, 0, 15), 40)[0]} y1={P(...local(s, 0, 15), 40)[1]} x2={P(...local(s, 0, 15), 50)[0]} y2={P(...local(s, 0, 15), 50)[1]} stroke="#2a2c30" strokeWidth="3" />
      <Caja b={resp} c="#33363c" />
    </g> },
  ]
}

// Mitad de un banco compartido (dos lugares enfrentados) con separador, monitores y plantitas.
const BANCOS = [[318, 450, 124], [450, 582, 124], [318, 450, 309], [450, 582, 309]]
function Banco({ x0, x1, y0, puestos }) {
  const y1 = y0 + 82, norte = puestos.filter(p => p.s.f === 180), sur = puestos.filter(p => p.s.f === 0)
  return <g>
    <Caja b={[x0, x0 + 4, y0, y1, 0, 58]} c="#efebe4" />
    <Caja b={[x0 + 4, x1 - 4, y0 + 36, y0 + 46, 14, 58]} c="#e9e4dc" sinSombra />
    <Caja b={[x1 - 4, x1, y0, y1, 0, 58]} c="#efebe4" />
    <Caja b={[x0, x1, y0, y1, 58, 62]} c="#fbf9f5" />
    {norte.map((p, i) => <Monitor key={'n' + i} {...p} />)}
    <Caja b={[x0, x1, y0 + 38, y0 + 44, 62, 90]} c="#e7e1d7" />
    {[335, 450, 565].filter(x => x >= x0 && x < x1).map(x => <Planta key={x} x={x} y={y0 + 41} z={90} t={0.42} i={x} />)}
    {sur.map((p, i) => <Monitor key={'s' + i} {...p} />)}
  </g>
}

// Planta en maceta: maceta proyectada y hojas dibujadas en pantalla.
function Planta({ x, y, z = 0, t = 1, i = 0 }) {
  const [sx, sy] = P(x, y, z), hp = 24 * t * V
  return <g transform={`translate(${sx.toFixed(1)} ${sy.toFixed(1)})`}>
    {z === 0 && <ellipse cx={8 * t} cy={3 * t} rx={17 * t} ry={7 * t} fill="rgb(95 72 45 / .15)" />}
    <path d={`M${-10 * t} ${-hp} L${10 * t} ${-hp} L${8 * t} 0 Q0 ${3 * t} ${-8 * t} 0 Z`} fill="#f2eee7" stroke="#cfc6b8" strokeWidth=".8" />
    <path d={`M${3 * t} ${-hp} L${10 * t} ${-hp} L${8 * t} 0 Q${5 * t} ${1.5 * t} ${3 * t} ${1.8 * t} Z`} fill="rgb(80 60 40 / .10)" />
    <ellipse cy={-hp} rx={10 * t} ry={4 * t} fill="#e2dbcf" /><ellipse cy={-hp} rx={8.4 * t} ry={3.2 * t} fill="#6b5038" />
    {Array.from({ length: 11 }, (_, j) => {
      const a = -80 + j * 16 + (rnd(i * 13 + j) - 0.5) * 16, l = (24 + rnd(i * 7 + j) * 20) * t
      return <ellipse key={j} cy={-l / 2} rx={4.4 * t} ry={l / 2} fill={['#3d7340', '#4f8a4a', '#5e9c55', '#467d43'][j % 4]} transform={`translate(0 ${-hp}) rotate(${a.toFixed(1)})`} />
    })}
  </g>
}

// Biblioteca baja con carpetas en la cara que mira a la cámara.
function Biblioteca({ b }) {
  const [x0, x1, y0, y1, , z1] = b, enY = y1 - y0 > x1 - x0, filas = Math.max(1, Math.floor((z1 - 6) / 24)), carp = []
  const L0 = enY ? y0 : x0, L1 = enY ? y1 : x1
  for (let f = 0; f < filas; f++) {
    const zb = 5 + f * 24
    for (let u = L0 + 4, j = 0; u < L1 - 9; j++) {
      const w = 5 + rnd(j + f * 31 + x0) * 4, alt = 15 + rnd(j * 3 + f + y0) * 5
      const col = ['#7a5236', '#3e5a7a', '#b5651d', '#f1ece2', '#5d6b4f', '#8b2f2f', '#d8cfbf'][Math.floor(rnd(j * 5 + f * 7 + x0 + y0) * 7)]
      const q = enY ? pts([x1 + 0.4, u, zb], [x1 + 0.4, u + w, zb], [x1 + 0.4, u + w, zb + alt], [x1 + 0.4, u, zb + alt]) : pts([u, y1 + 0.4, zb], [u + w, y1 + 0.4, zb], [u + w, y1 + 0.4, zb + alt], [u, y1 + 0.4, zb + alt])
      carp.push(<polygon key={f + '-' + j} points={q} fill={col} stroke="rgb(0 0 0 / .15)" strokeWidth=".5" />)
      u += w + 1 + (rnd(j * 11 + f) > 0.85 ? 6 : 0)
    }
  }
  return <g><Caja b={b} c="#e9dcc8" />
    {Array.from({ length: filas }, (_, f) => { const zb = 3 + f * 24; return <polygon key={'e' + f} points={enY ? pts([x1 + 0.3, y0 + 2, zb], [x1 + 0.3, y1 - 2, zb], [x1 + 0.3, y1 - 2, zb + 22], [x1 + 0.3, y0 + 2, zb + 22]) : pts([x0 + 2, y1 + 0.3, zb], [x1 - 2, y1 + 0.3, zb], [x1 - 2, y1 + 0.3, zb + 22], [x0 + 2, y1 + 0.3, zb + 22])} fill="#b9a487" /> })}
    {carp}
  </g>
}

// Polígono de una elipse o círculo de la planta a una altura (mesa ratona, dispenser, lámpara).
const elipse = (cx, cy, rx, ry, z) => Array.from({ length: 28 }, (_, i) => { const a = i / 28 * 2 * Math.PI; return P(cx + rx * Math.cos(a), cy + ry * Math.sin(a), z).map(n => n.toFixed(1)).join(',') }).join(' ')
function Cilindro({ x, y, rx, ry = rx, z0 = 0, z1, c, tapa }) {
  const n = 10, capas = Array.from({ length: n + 1 }, (_, i) => z0 + (z1 - z0) * i / n)
  return <g>
    {z0 === 0 && <polygon points={elipse(x + 6, y + 6, rx + 3, ry + 3, 0)} fill="rgb(95 72 45 / .14)" />}
    {capas.slice(0, -1).map((z, i) => <polygon key={i} points={elipse(x, y, rx, ry, z)} fill={tono(c, 0.8)} />)}
    <polygon points={elipse(x, y, rx, ry, z1)} fill={tapa || c} stroke={tono(c, 0.75)} strokeWidth=".7" />
  </g>
}

/* ───────────── Lo fijo: paredes, ventanales, piso, living, sala ───────────── */

// Ventanal: pared izquierda (x = 20) y del fondo (y = 20) con la esquina curva.
const MURO = [[20, 780], [20, 140], ...Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (1 + 0.5 * (i + 1) / 10); return [140 + 120 * Math.cos(a), 140 + 120 * Math.sin(a)] }), [140, 20], [1180, 20]]
const ALTO_VIDRIO = 150

function Defs() {
  return <defs>
    <linearGradient id="ofiFondo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#36302a" /><stop offset="1" stopColor="#221e1b" /></linearGradient>
    <linearGradient id="ofiCielo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e9f0f5" /><stop offset="1" stopColor="#c8d7e2" /></linearGradient>
    <pattern id="ofiVentanas" width="6" height="7" patternUnits="userSpaceOnUse"><rect x="1" y="1" width="3" height="3.5" fill="#f5f8fa" opacity=".55" /></pattern>
    <filter id="ofiSombraS" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="1" dy="2" stdDeviation="1.5" floodColor="#3b2c1c" floodOpacity=".3" /></filter>
    <filter id="ofiDifuso" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
    <clipPath id="ofiVidrio"><polygon points={[...MURO.map(p => pts([p[0], p[1], 0])), ...[...MURO].reverse().map(p => pts([p[0], p[1], ALTO_VIDRIO]))].join(' ')} /></clipPath>
    <clipPath id="ofiPisoClip"><polygon points={pts(...MURO, [1180, 780])} /></clipPath>
  </defs>
}

// Ciudad detrás del vidrio: edificios en dos planos, recortados por el ventanal.
function Ciudad() {
  const lejos = [], cerca = []
  const base = sx => (40 + Math.abs(sx) / C) * S + 30
  for (let sx = -560, i = 0; sx < 860; i++) {
    const w = 16 + rnd(i * 3.1) * 26, h = 50 + rnd(i * 7.7) * 95, b = base(sx)
    lejos.push(<rect key={i} x={sx} y={b - h - 18} width={w} height={h + 60} fill={['#b9c9d5', '#c7d4de', '#aebfcc'][i % 3]} />)
    sx += w + 1
  }
  for (let sx = -560, i = 0; sx < 860; i++) {
    const w = 22 + rnd(i * 5.3 + 2) * 34, h = 25 + rnd(i * 9.1 + 1) * 70, b = base(sx)
    cerca.push(<g key={i}><rect x={sx} y={b - h} width={w} height={h + 40} fill={['#93a8b8', '#a3b5c3', '#879dae', '#9db0bf'][i % 4]} />
      <rect x={sx + 2} y={b - h + 3} width={w - 4} height={h + 30} fill="url(#ofiVentanas)" /></g>)
    sx += w + 3 + rnd(i) * 10
  }
  return <g clipPath="url(#ofiVidrio)">
    <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="url(#ofiCielo)" />
    {lejos}{cerca}
    <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="#fff" opacity=".2" />
  </g>
}

const Fondo = memo(function Fondo() {
  const rotulo = (t, x, y, ancla = 'start') => { const [ex, ey] = P(x, y); return <text key={t} transform={`matrix(${C} ${S} ${-C} ${S} ${ex.toFixed(1)} ${ey.toFixed(1)})`} fontSize="17" fontWeight="700" letterSpacing="3" fill="#b3a48d" textAnchor={ancla} style={{ fontFamily: FUENTE }}>{t}</text> }
  const montantes = []
  for (let y = 780; y > 140; y -= 80) montantes.push([20, y])
  MURO.slice(2, -2).forEach((p, i) => { if (i % 3 === 1) montantes.push(p) })
  for (let x = 140; x <= 1180; x += 80) montantes.push([x, 20])
  const grilla = []
  for (let v = 100; v < 1180; v += 80) grilla.push(<line key={'x' + v} x1={P(v, 20)[0]} y1={P(v, 20)[1]} x2={P(v, 780)[0]} y2={P(v, 780)[1]} />)
  for (let v = 100; v < 780; v += 80) grilla.push(<line key={'y' + v} x1={P(20, v)[0]} y1={P(20, v)[1]} x2={P(1180, v)[0]} y2={P(1180, v)[1]} />)
  return <g>
    <Ciudad />
    {/* Marco del ventanal: zócalo, travesaño, montantes y viga de arriba */}
    <polygon points={[...MURO.map(p => pts([p[0], p[1], 0])), ...[...MURO].reverse().map(p => pts([p[0], p[1], 7]))].join(' ')} fill="#d9d2c6" />
    <polyline points={MURO.map(p => pts([p[0], p[1], 112])).join(' ')} fill="none" stroke="#f4f1ec" strokeWidth="2.5" />
    {montantes.map(([x, y], i) => <line key={i} x1={P(x, y, 0)[0]} y1={P(x, y, 0)[1]} x2={P(x, y, ALTO_VIDRIO)[0]} y2={P(x, y, ALTO_VIDRIO)[1]} stroke="#f4f1ec" strokeWidth="3.5" />)}
    <polygon points={[...MURO.map(p => pts([p[0], p[1], ALTO_VIDRIO])), ...[...MURO].reverse().map(p => pts([p[0], p[1], ALTO_VIDRIO + 14]))].join(' ')} fill="#f1ede6" stroke="#d6cec2" strokeWidth=".8" />

    {/* Piso, grilla de placas, sala y luz de ventana */}
    <polygon points={pts(...MURO, [1180, 780])} fill="#ebe3d6" />
    <g stroke="#e0d7c8" strokeWidth="1" clipPath="url(#ofiPisoClip)">{grilla}</g>
    <polygon points={pts([750, 480], [1170, 480], [1170, 770], [750, 770])} fill="#e4dbcc" />
    <g clipPath="url(#ofiPisoClip)"><g filter="url(#ofiDifuso)" fill="#fffaf0" opacity=".75">
      {[70, 270, 480, 700].map(x => <polygon key={x} points={pts([x, 20], [x + 75, 20], [x + 365, 780], [x + 290, 780])} />)}
      {[120, 360, 600].map(y => <polygon key={y} points={pts([20, y], [20, y + 70], [620, y + 260], [620, y + 190])} />)}
    </g></g>
    <polygon points={pts([945, 125], [1085, 125], [1085, 340], [945, 340])} fill="#d9cab2" />
    <polygon points={pts([952, 132], [1078, 132], [1078, 333], [952, 333])} fill="none" stroke="#cbb99d" strokeWidth="1.5" />
    <polygon points={pts([860, 560], [1100, 560], [1100, 680], [860, 680])} fill="#d8cdbb" />

    {rotulo('DISEÑO Y COTIZACIÓN', 66, 226)}{rotulo('CONTENIDOS Y REDES', 66, 398)}{rotulo('COMPRAS Y TALLER', 66, 540)}
    {rotulo('COMERCIAL', 450, 266, 'middle')}{rotulo('MERCADO', 450, 652, 'middle')}{rotulo('DIRECCIÓN', 770, 282, 'middle')}
    {rotulo('DESCANSO', 1010, 400, 'middle')}{rotulo('SALA DE REUNIONES', 960, 758, 'middle')}
  </g>
})

// Muebles fijos con su profundidad. Se arma una sola vez.
const FIJOS = (() => {
  const it = [], pared = '#f3efe9'
  const add = (k, b, el, sesgo = 0) => it.push({ k, d: centro(b) + sesgo, el: <g key={k}>{el}</g> })
  // Paneles de los cubículos y paredes de la sala de reuniones
  ;[[58, 236, 165, 8], [58, 404, 165, 8], [58, 512, 165, 8], [652, 58, 8, 190], [884, 58, 8, 240], [800, 290, 92, 8], [912, 58, 8, 200], [330, 588, 8, 40]]
    .forEach(([x, y, w, h]) => it.push(...cajas([x, x + w, y, y + h, 0, 72], pared)))
  it.push(...cajas([805, 1180, 470, 480, 0, 104], pared), ...cajas([740, 752, 470, 480, 0, 104], pared), ...cajas([740, 750, 480, 780, 0, 104], pared))
  // Pantalla en la pared de la sala
  add('tv', [930, 1030, 480, 483, 0, 0], <Caja b={[930, 1030, 480, 484, 48, 96]} c="#202226" pant="y" pcol="#30475c" />, 1)
  // Antepecho bajo del frente (la pared que da a la cámara está cortada, como en una maqueta)
  it.push(...cajas([1170, 1180, 20, 780, 0, 16], '#e6e1d8', 0, 70), ...cajas([20, 560, 770, 780, 0, 16], '#e6e1d8', 0, 70), ...cajas([640, 1180, 770, 780, 0, 16], '#e6e1d8', 0, 70))
  // Bibliotecas
  ;[[836, 876, 72, 240, 0, 80], [70, 220, 686, 720, 0, 56], [394, 506, 594, 624, 0, 54]].forEach((b, i) => add('bib' + i, b, <Biblioteca b={b} />))
  // Living: sillón en L, sillón individual, mesa ratona y lámpara
  const tela = '#dcd6cc'
  it.push(...cajas([955, 1093, 74, 112, 0, 30], tela, -40, 50), ...cajas([955, 1137, 62, 74, 0, 62], tela, 0, 50), ...cajas([955, 967, 74, 112, 30, 44], tela, 2))
  it.push(...cajas([1093, 1125, 74, 304, 0, 30], tela, -40, 50), ...cajas([1125, 1137, 74, 304, 0, 62], tela, 0, 50), ...cajas([1093, 1125, 292, 304, 30, 44], tela, 2))
  it.push(...cajas([952, 992, 300, 334, 0, 28], tela, -40), ...cajas([952, 992, 334, 342, 0, 58], tela), ...cajas([946, 952, 300, 342, 0, 42], tela), ...cajas([992, 998, 300, 342, 0, 42], tela))
  add('ratona', [977, 1053, 189, 241], <g><Cilindro x={1015} y={215} rx={38} ry={26} z0={22} z1={27} c="#c9a27a" /><Caja b={[1010, 1020, 210, 220, 0, 22]} c="#8c6a4a" />
    <Caja b={[1000, 1018, 206, 219, 27, 28]} c="#f6f2ea" /><Cilindro x={1034} y={222} rx={4} z0={27} z1={33} c="#ffffff" /></g>, 30)
  add('lampara', [947, 969, 264, 286], <g><Cilindro x={958} y={275} rx={11} z0={0} z1={34} c="#c9a27a" /><Cilindro x={958} y={275} rx={7} z0={34} z1={50} c="#f4ead0" tapa="#fff4cf" /></g>)
  // Sala de reuniones: mesa, sillas y pedestales
  it.push(...cajas([915, 935, 610, 630, 0, 54], '#5a5650'), ...cajas([1025, 1045, 610, 630, 0, 54], '#5a5650'))
  it.push(...cajas([880, 1080, 580, 660, 54, 59], '#efe9df', 0, 50))
  SILLAS_SALA.forEach(([x, y, f], i) => it.push(...silla({ x, y, f }, 'ss' + i)))
  // Dispenser de agua e impresora
  add('agua', [619, 641, 509, 531], <g><Cilindro x={630} y={520} rx={11} z0={0} z1={56} c="#eef1f3" /><Cilindro x={630} y={520} rx={8} z0={56} z1={78} c="#9fc2dc" tapa="#bcd6e8" /></g>)
  add('impresora', [622, 660, 588, 616], <g><Caja b={[622, 660, 588, 616, 0, 44]} c="#ebe8e3" /><Caja b={[626, 656, 591, 606, 44, 47]} c="#3a3d42" /></g>)
  // Plantas
  ;[[232, 72, 1], [632, 112, 1.1], [690, 258, 1], [1125, 358, 1.2], [1145, 505, 1.1], [1145, 748, 1.1], [772, 752, 1], [85, 465, 1.2], [700, 728, 1.2], [240, 748, 1], [935, 278, 0.9]]
    .forEach(([x, y, t], i) => add('pl' + i, [x, x, y, y], <Planta x={x} y={y} t={t} i={i} />))
  return it
})()

const CSS = `
.ofi *{pointer-events:none}
.ofi .ofi-p,.ofi .ofi-p *{pointer-events:auto}
.ofi .ofi-p{cursor:pointer;outline:none}
.ofi .ofi-p:focus-visible .pill{stroke:#2f6fed;stroke-width:2.5}
.ofi .ofi-ind,.ofi .ofi-puntos,.ofi .ofi-alerta{display:none}
.ofi .ofi-ind-s{display:none}.ofi .ofi-elegido .ofi-ind-s{display:inline}
.ofi .ofi-p{transition:opacity .3s}.ofi .ofi-tenue{opacity:.25}
.ofi .ofi-elegido .pill{stroke:#0d7665;stroke-width:2.5}
.ofi .ofi-espera .ofi-ind-e,.ofi .ofi-trabado .ofi-ind-t,.ofi .ofi-tipea .ofi-puntos,.ofi .ofi-trabado .ofi-alerta{display:inline}
.ofi .ofi-camina .ofi-ind,.ofi .ofi-camina .ofi-puntos,.ofi .ofi-camina .ofi-alerta{display:none}
.ofi .ofi-atras .vf,.ofi .ofi-p:not(.ofi-atras) .vb{display:none}
.ofi .cuerpo,.ofi .mu,.ofi .pa,.ofi .ua,.ofi .fa{transition:transform .6s ease-in-out}
.ofi .ua1{transform:rotate(8deg)}.ofi .ua2{transform:rotate(-8deg)}.ofi .fa1{transform:rotate(-8deg)}.ofi .fa2{transform:rotate(8deg)}
.ofi .ofi-p:not(.ofi-pie) .cuerpo{transform:translateY(22px)}
.ofi .ofi-p:not(.ofi-pie) .vf .mu{transform:rotate(-59deg)}.ofi .ofi-p:not(.ofi-pie) .vf .pa{transform:rotate(59deg)}
.ofi .vb .mu{transition:transform .6s ease-in-out,opacity .35s}
.ofi .ofi-p:not(.ofi-pie) .vb .mu{transform:rotate(-120deg);opacity:0}.ofi .ofi-p:not(.ofi-pie) .vb .pa{transform:rotate(160deg)}
.ofi .ofi-tipea:not(.ofi-pie) .ua1{transform:rotate(-38deg)}.ofi .ofi-tipea:not(.ofi-pie) .fa1{transform:rotate(-38deg)}
.ofi .ofi-tipea:not(.ofi-pie) .ua2{transform:rotate(-42deg)}.ofi .ofi-tipea:not(.ofi-pie) .fa2{transform:rotate(-34deg)}
.ofi .ofi-espera:not(.ofi-pie) .ua1{transform:rotate(165deg)}.ofi .ofi-espera:not(.ofi-pie) .fa1{transform:rotate(15deg)}
.ofi .ofi-espera:not(.ofi-pie) .ua2{transform:rotate(-40deg)}.ofi .ofi-espera:not(.ofi-pie) .fa2{transform:rotate(-36deg)}
.ofi .ofi-trabado:not(.ofi-pie) .ua1{transform:rotate(140deg)}.ofi .ofi-trabado:not(.ofi-pie) .fa1{transform:rotate(124deg)}
.ofi .ofi-trabado:not(.ofi-pie) .ua2{transform:rotate(-140deg)}.ofi .ofi-trabado:not(.ofi-pie) .fa2{transform:rotate(-124deg)}
.ofi .ofi-sala:not(.ofi-pie) .ua1{transform:rotate(-25deg)}.ofi .ofi-sala:not(.ofi-pie) .fa1{transform:rotate(-145deg)}
.ofi .ofi-sala:not(.ofi-pie) .ua2{transform:rotate(-20deg)}.ofi .ofi-sala:not(.ofi-pie) .fa2{transform:rotate(-60deg)}
.ofi .ofi-living:not(.ofi-pie) .ua1{transform:rotate(-12deg)}.ofi .ofi-living:not(.ofi-pie) .fa1{transform:rotate(-45deg)}
.ofi .ofi-living:not(.ofi-pie) .ua2{transform:rotate(-16deg)}.ofi .ofi-living:not(.ofi-pie) .fa2{transform:rotate(-50deg)}
.ofi .ofi-pulso{transform-box:fill-box;transform-origin:center}
.ofi .ofi-tipea:not(.ofi-pie) .fa1{animation:ofiTec1 .24s ease-in-out infinite alternate}
.ofi .ofi-tipea:not(.ofi-pie) .fa2{animation:ofiTec2 .24s ease-in-out .12s infinite alternate}
.ofi .ofi-tipea:not(.ofi-pie) .cab{animation:ofiCab 3.2s ease-in-out infinite}
.ofi .ofi-espera:not(.ofi-pie) .fa1{animation:ofiSaluda .9s ease-in-out infinite alternate}
.ofi .ofi-espera:not(.ofi-pie) .cab{animation:ofiMira 5s ease-in-out infinite}
.ofi .ofi-trabado:not(.ofi-pie) .cab{animation:ofiNo 1.6s ease-in-out infinite}
.ofi .ofi-sala:not(.ofi-pie) .cab{animation:ofiAsiente 4s ease-in-out infinite}
.ofi .ofi-living:not(.ofi-pie) .cab{animation:ofiMira 8s ease-in-out infinite}
.ofi .ofi-pulso{animation:ofiPulso 1.8s ease-out infinite}
.ofi .ofi-camina .cab{animation:none}
.ofi .ofi-camina .mu1,.ofi .ofi-camina .ua2{animation:ofiPaso .42s ease-in-out infinite alternate}
.ofi .ofi-camina .mu2,.ofi .ofi-camina .ua1{animation:ofiPaso .42s ease-in-out infinite alternate-reverse}
.ofi .ofi-camina .pa1{animation:ofiRodilla .42s ease-in-out infinite alternate}
.ofi .ofi-camina .pa2{animation:ofiRodilla .42s ease-in-out infinite alternate-reverse}
.ofi .ofi-camina .cuerpo{animation:ofiRebote .21s ease-in-out infinite alternate}
.ofi .ofi-pant-trabajando{animation:ofiPant 1.6s steps(2) infinite}
.ofi .ofi-pant-trabado{animation:ofiPant .7s steps(2) infinite}
.ofi .ofi-puntos circle{animation:ofiPunto 1.1s ease-in-out infinite}
.ofi.ofi-pausa *{animation-play-state:paused!important}
@keyframes ofiTec1{from{transform:rotate(-38deg)}to{transform:rotate(-46deg)}}
@keyframes ofiTec2{from{transform:rotate(-34deg)}to{transform:rotate(-42deg)}}
@keyframes ofiSaluda{from{transform:rotate(0deg)}to{transform:rotate(32deg)}}
@keyframes ofiCab{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}
@keyframes ofiMira{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(12deg)}}
@keyframes ofiAsiente{0%,100%{transform:rotate(0)}50%{transform:rotate(9deg)}}
@keyframes ofiNo{0%,100%{transform:rotate(0)}25%{transform:rotate(-14deg)}75%{transform:rotate(14deg)}}
@keyframes ofiPulso{from{transform:scale(.8);opacity:.9}to{transform:scale(1.5);opacity:0}}
@keyframes ofiPaso{from{transform:rotate(-24deg)}to{transform:rotate(24deg)}}
@keyframes ofiRodilla{from{transform:rotate(0deg)}to{transform:rotate(28deg)}}
@keyframes ofiRebote{from{transform:translateY(0)}to{transform:translateY(-1.5px)}}
@keyframes ofiPant{50%{opacity:.55}}
@keyframes ofiPunto{0%,100%{opacity:.25}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){.ofi *{animation:none!important;transition:none!important}}
`
export default memo(OficinaPlano)
