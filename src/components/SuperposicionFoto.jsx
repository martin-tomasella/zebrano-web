import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Btn } from './ui'

// v80 (07/12/2026): superposición técnica sobre la foto del lugar. Se marcan 4 puntos (abajo-izq, abajo-der, arriba-der, arriba-izq)
// del rectángulo que ocupa el mueble de esa pared; los módulos se dibujan en perspectiva con sus medidas exactas (no es IA).

// Misma ubicación que el plano técnico (generarSVG del cotizador): bajos y columnas en el piso, alacenas colgadas.
export function layoutPared(mods) {
  const esAlac = m => /alacena|a[eé]reo/i.test(`${m.familia ?? ''} ${m.nombre ?? ''}`)
  const colTop = Math.max(0, ...mods.filter(m => !esAlac(m) && Number(m.alto_mm) >= 1500).map(m => Number(m.alto_mm)))
  let xA = 0, xB = 0
  const cajas = []
  for (const m of mods.flatMap(m => Array.from({ length: Math.max(1, Number(m.cantidad) || 1) }, () => m))) {
    const w = Number(m.ancho_mm) || 0, h = Number(m.alto_mm) || 0
    if (esAlac(m)) { const y = /heladera/i.test(m.nombre ?? '') ? 1800 : colTop && colTop - h >= 1300 ? colTop - h : 1450; cajas.push({ m, x: xA, y, w, h }); xA += w }
    else if (h >= 1500) { const x = Math.max(xA, xB); cajas.push({ m, x, y: 0, w, h }); xA = xB = x + w }
    else { cajas.push({ m, x: xB, y: 0, w, h }); xB += w }
  }
  return { cajas, W: Math.max(1, ...cajas.map(c => c.x + c.w)), H: Math.max(1, ...cajas.map(c => c.y + c.h)) }
}

// Cuadrado unidad -> cuadrilátero (Heckbert). Puntos: [abajo-izq, abajo-der, arriba-der, arriba-izq].
export function homografia([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1
  const g = den ? (dx3 * dy2 - dx2 * dy3) / den : 0, h = den ? (dx1 * dy3 - dx3 * dy1) / den : 0
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3
  return (u, v) => { const z = g * u + h * v + 1; return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z] }
}

function Pared({ url, mods, n, puntosIni, onGuardar }) {
  const [pts, setPts] = useState(puntosIni || [])
  const [tam, setTam] = useState(null)
  const img = useRef(null)
  const { cajas, W, H } = useMemo(() => layoutPared(mods), [mods])
  const marcar = e => {
    if (pts.length >= 4 || !tam) return
    const r = img.current.getBoundingClientRect()
    const nuevo = [...pts, [(e.clientX - r.left) * tam[0] / r.width, (e.clientY - r.top) * tam[1] / r.height]]
    setPts(nuevo); if (nuevo.length === 4) onGuardar(nuevo)
  }
  const P = pts.length === 4 ? homografia(pts) : null
  const q = (x, y) => P(x / W, y / H).map(Math.round).join(',')
  const sw = tam ? Math.max(2, tam[0] / 400) : 2
  const faltan = ['abajo a la izquierda', 'abajo a la derecha', 'arriba a la derecha', 'arriba a la izquierda'][pts.length]
  return <figure style={{ margin: '0 0 16px' }}>
    <figcaption style={{ fontSize: 13, color: 'var(--z-text-2)', marginBottom: 4 }}>
      Pared {n}: {(W / 1000).toLocaleString('es-AR')} m de largo × {(H / 1000).toLocaleString('es-AR')} m de alto.{' '}
      {faltan ? `Tocá en la foto la esquina ${faltan} de donde va el mueble (punto ${pts.length + 1} de 4).` : 'Superposición con las medidas del diseño.'}
    </figcaption>
    <div style={{ position: 'relative', cursor: faltan ? 'crosshair' : 'default' }} onClick={marcar}>
      <img ref={img} src={url} alt={`Foto del lugar, pared ${n}`} style={{ width: '100%', display: 'block', borderRadius: 10 }}
        onLoad={e => setTam([e.target.naturalWidth, e.target.naturalHeight])} />
      {tam && <svg viewBox={`0 0 ${tam[0]} ${tam[1]}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
        {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={sw * 4} fill="#2fb9a0" stroke="#fff" strokeWidth={sw} />)}
        {P && cajas.map((c, i) => {
          const pu = Number(c.m.puertas) || 0, cj = Number(c.m.cajones) || 0
          const [lx, ly] = P((c.x + c.w / 2) / W, (c.y + c.h / 2) / H)
          return <g key={i}>
            <polygon points={[q(c.x, c.y), q(c.x + c.w, c.y), q(c.x + c.w, c.y + c.h), q(c.x, c.y + c.h)].join(' ')} fill="rgba(255,255,255,.55)" stroke="#1d2b36" strokeWidth={sw} />
            {pu >= 2 && Array.from({ length: pu - 1 }, (_, k) => { const x = c.x + c.w * (k + 1) / pu; return <polyline key={k} points={`${q(x, c.y)} ${q(x, c.y + c.h)}`} stroke="#1d2b36" strokeWidth={sw / 2} fill="none" /> })}
            {/* ponytail: cajones como franjas iguales (en la mitad de abajo si también hay puertas); alturas reales cuando el diseño las guarde */}
            {cj > 0 && Array.from({ length: cj }, (_, k) => { const y = c.y + (pu ? c.h / 2 : c.h) * (k + 1) / cj; return <polyline key={'c' + k} points={`${q(c.x, y)} ${q(c.x + c.w, y)}`} stroke="#1d2b36" strokeWidth={sw / 2} fill="none" /> })}
            <text x={lx} y={ly} textAnchor="middle" fontSize={sw * 7} fontFamily="Arial" fontWeight="bold" fill="#1d2b36" stroke="#fff" strokeWidth={sw / 2} paintOrder="stroke">{c.m.nombre} · {c.w}</text>
          </g>
        })}
      </svg>}
    </div>
    {pts.length > 0 && <div style={{ marginTop: 6 }}><Btn small variant="ghost" icon="refresh" onClick={() => { setPts([]); onGuardar(null) }}>Volver a marcar</Btn></div>}
  </figure>
}

// Una foto por pared, en el mismo orden que el render: foto 1 = pared 1.
export default function SuperposicionFoto({ sid, modulos }) {
  const [fotos, setFotos] = useState([]), [cx, setCx] = useState({})
  useEffect(() => {
    if (!sid) return
    Promise.all([
      supabase.from('cotizacion_sesiones').select('contexto_extra').eq('id', sid).maybeSingle(),
      supabase.from('cotizacion_mensajes').select('imagenes').eq('sesion_id', sid).eq('rol', 'user').order('created_at', { ascending: false }).limit(20),
    ]).then(([{ data: s }, { data: ms }]) => {
      const c = s?.contexto_extra || {}
      setCx(c); setFotos(c.fotos_lugar?.length ? c.fotos_lugar : (ms || []).find(m => (m.imagenes || []).length)?.imagenes || [])
    })
  }, [sid])
  const paredes = [...new Set(modulos.map(m => m.pared || ''))]
  const guardar = async (url, pts) => {
    const { data: s } = await supabase.from('cotizacion_sesiones').select('contexto_extra').eq('id', sid).maybeSingle()
    const c = s?.contexto_extra || {}
    await supabase.from('cotizacion_sesiones').update({ contexto_extra: { ...c, superposicion: { ...(c.superposicion || {}), [url]: pts } } }).eq('id', sid)
  }
  if (!fotos.length) return null
  return <div>
    {fotos.map((u, i) => {
      const ms = fotos.length === 1 ? modulos : modulos.filter(m => (m.pared || '') === paredes[i])
      return ms.length ? <Pared key={u} url={u} mods={ms} n={i + 1} puntosIni={cx.superposicion?.[u]} onGuardar={pts => guardar(u, pts)} /> : null
    })}
  </div>
}
