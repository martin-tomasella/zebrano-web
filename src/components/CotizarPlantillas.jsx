import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

// Cotizador por plantillas (orden #22): cocina, placard, vestidor, vanitory, etc. por metro lineal o unidad, con la lista de precios.
// Los precios solo cambian aprobando una propuesta de Nogal (cotiz_proponer_precios → Oficina/Alfred → trigger). Nada cambia solo.
// Guardar crea el cliente (si es nuevo) y el proyecto en Cotizado (cotiz_plantilla_guardar): entra al embudo y a sus seguimientos.
const $ = n => n == null ? '—' : '$' + Math.round(n).toLocaleString('es-AR')
const UNIDAD = { ml: 'm lineal', m2: 'm²', unidad: 'unidad' }
const TIPOS = [['cocina', 'Cocina'], ['dormitorio', 'Dormitorio / placard'], ['vestidor', 'Vestidor'], ['bano', 'Baño'], ['living', 'Living'], ['home_office', 'Escritorio'], ['custom', 'Otro']]
const fila = () => ({ key: crypto.randomUUID(), clave: '', cantidad: '' })

function useListaPrecios(refrescar) {
  const [pl, setPl] = useState([]), [pend, setPend] = useState({}), [param, setParam] = useState({}), [dolar, setDolar] = useState(null)
  useEffect(() => {
    Promise.all([
      supabase.from('cotiz_plantillas').select('*').eq('activo', true).order('orden'),
      supabase.from('agente_propuestas').select('id,created_at,accion').eq('tipo', 'cambio_precio').in('estado', ['nueva', 'enviada', 'error_envio']).order('created_at'),
      supabase.from('cotiz_parametros').select('clave,valor').in('clave', ['factor_gremio', 'factura_pct']),
      supabase.from('tipos_cambio').select('oficial_venta').not('oficial_venta', 'is', null).order('fecha', { ascending: false }).limit(1),
    ]).then(([a, b, c, d]) => {
      setPl(a.data || [])
      const p = {}; (b.data || []).forEach(x => (x.accion?.cambios || []).forEach(cm => { p[cm.clave] = { ...(p[cm.clave] || {}), ...cm } }))
      setPend(p)
      setParam(Object.fromEntries((c.data || []).map(x => [x.clave, Number(x.valor)])))
      setDolar(d.data?.[0]?.oficial_venta || null)
    })
  }, [refrescar])
  return { pl, pend, param, dolar }
}

export function Plantillas() {
  const { pl, pend, param, dolar } = useListaPrecios(0)
  const [filas, setFilas] = useState([fila()]), [canal, setCanal] = useState('final'), [factura, setFactura] = useState(false)
  const [clientes, setClientes] = useState([]), [cli, setCli] = useState({ id: '', nombre: '', telefono: '' }), [trabajo, setTrabajo] = useState(''), [tipo, setTipo] = useState('cocina')
  const [msg, setMsg] = useState(''), [guardando, setGuardando] = useState(false)
  useEffect(() => { supabase.from('clientes').select('id,nombre').eq('activo', true).order('nombre').limit(500).then(({ data }) => setClientes(data || [])) }, [])

  const calc = useMemo(() => {
    const renglones = filas.map(f => {
      const p = pl.find(x => x.clave === f.clave), cant = Number(f.cantidad) || 0
      if (!p || !cant) return { ...f, p, cant }
      const precio = p.precio_unidad ?? pend[p.clave]?.precio_unidad ?? null
      const sinAprobar = p.precio_unidad == null && precio != null
      const minimo = p.precio_unidad != null ? p.minimo : (pend[p.clave]?.minimo ?? p.minimo)
      const sub = precio == null ? null : Math.max(precio * cant, Number(minimo) || 0)
      return { ...f, p, cant, precio, sinAprobar, sub }
    })
    const validos = renglones.filter(r => r.p && r.cant)
    let total = validos.reduce((s, r) => s + (r.sub || 0), 0)
    if (canal === 'gremio') total *= param.factor_gremio || 1
    if (factura) total *= 1 + (param.factura_pct || 0) / 100
    return { renglones, validos, total, sinPrecio: validos.some(r => r.precio == null), sinAprobar: validos.some(r => r.sinAprobar) }
  }, [filas, pl, pend, canal, factura, param])

  const puedeGuardar = calc.validos.length > 0 && !calc.sinPrecio && !calc.sinAprobar && calc.total > 0 && (cli.id || cli.nombre.trim())
  async function guardar() {
    setGuardando(true); setMsg('')
    const detalle = ['Cotización por plantillas (' + (canal === 'gremio' ? 'gremio' : 'cliente final') + (factura ? ', con factura' : '') + ', sin IVA):',
      ...calc.validos.map(r => `- ${r.p.nombre}: ${r.cant} ${UNIDAD[r.p.unidad]} × ${$(r.precio)} = ${$(r.sub)}`), `Total: ${$(calc.total)}`].join('\n')
    const { data, error } = await supabase.rpc('cotiz_plantilla_guardar', {
      p_cliente_id: cli.id || null, p_cliente_nombre: cli.nombre, p_telefono: cli.telefono, p_nombre: trabajo, p_tipo_trabajo: tipo, p_monto: Math.round(calc.total), p_detalle: detalle,
    })
    setGuardando(false)
    setMsg(error ? 'No se pudo guardar: ' + error.message : `Guardada en Proyectos como Cotizado (${$(calc.total)}). Entró al embudo: el seguimiento del día 2 lo prepara Cedro para tu aprobación.`)
    if (data) { setFilas([fila()]); setTrabajo('') }
  }

  const set = (key, k, v) => setFilas(fs => fs.map(f => f.key === key ? { ...f, [k]: v } : f))
  return (
    <div className="grid gap-5">
      <section className="surface p-5">
        <div className="flex flex-wrap gap-3 items-center mb-4">
          <h3 className="text-[15px] font-semibold text-z-ink mr-auto">Cotizar con plantillas</h3>
          <div className="z-seg" role="group" aria-label="Canal">
            {[['final', 'Cliente final'], ['gremio', `Gremio (× ${param.factor_gremio ?? '…'})`]].map(([k, l]) => <button key={k} aria-pressed={canal === k} onClick={() => setCanal(k)}>{l}</button>)}
          </div>
          <label className="inline-flex items-center gap-2 text-[13px]"><input type="checkbox" checked={factura} onChange={e => setFactura(e.target.checked)} />Con factura (+{param.factura_pct ?? '…'} %)</label>
        </div>
        <div className="grid gap-2">
          {calc.renglones.map(r => (
            <div key={r.key} className="grid gap-2 items-center" style={{ gridTemplateColumns: 'minmax(180px, 2fr) minmax(90px, 1fr) minmax(140px, 1.4fr) auto' }}>
              <select value={r.clave} onChange={e => set(r.key, 'clave', e.target.value)} aria-label="Plantilla">
                <option value="">Elegí un mueble…</option>
                {pl.map(p => <option key={p.clave} value={p.clave}>{p.nombre}</option>)}
              </select>
              <input type="number" min="0" step="0.05" value={r.cantidad} onChange={e => set(r.key, 'cantidad', e.target.value)} placeholder={r.p ? UNIDAD[r.p.unidad] : 'Cantidad'} aria-label="Cantidad" />
              <div className="text-[13px]">
                {!r.p ? <span className="text-z-ink-4">—</span>
                  : r.precio == null ? <span style={{ color: 'var(--z-error)' }}>Sin precio en la lista</span>
                  : <><strong className="text-z-ink">{r.sub != null ? $(r.sub) : $(r.precio) + ' / ' + UNIDAD[r.p.unidad]}</strong>
                    <span className="text-z-ink-3"> · {$(r.precio)} por {UNIDAD[r.p.unidad]}</span>
                    {r.sinAprobar && <span className="badge badge-warning" style={{ marginLeft: 6 }}>precio sin aprobar</span>}</>}
              </div>
              <button className="btn btn-quiet btn-sm" aria-label="Quitar renglón" onClick={() => setFilas(fs => fs.length > 1 ? fs.filter(f => f.key !== r.key) : [fila()])}>Quitar</button>
            </div>
          ))}
        </div>
        <button className="btn btn-secondary btn-sm mt-3" onClick={() => setFilas(fs => [...fs, fila()])}>+ Agregar mueble</button>
        <div className="mt-5 flex flex-wrap items-baseline gap-3 border-t border-z-line pt-4">
          <span className="text-[13px] text-z-ink-3">Total sin IVA</span>
          <span className="text-[26px] font-[650] text-z-ink" style={{ fontVariantNumeric: 'tabular-nums' }}>{$(calc.total)}</span>
          {dolar && calc.total > 0 && <span className="text-[13px] text-z-ink-3">USD {Math.round(calc.total / dolar).toLocaleString('es-AR')} al oficial</span>}
        </div>
        {calc.sinAprobar && <p className="text-[13px] mt-2" style={{ color: 'var(--z-warning)' }}>Incluye precios propuestos que Martín todavía no aprobó: sirven de referencia, pero no se puede guardar ni mandar hasta el dale.</p>}
        {calc.sinPrecio && <p className="text-[13px] mt-2" style={{ color: 'var(--z-error)' }}>Hay muebles sin precio. Proponé uno en "Lista de precios".</p>}
        <p className="text-[12px] text-z-ink-3 mt-2">Precio de referencia por plantilla (melamina blanca, como los presupuestos de los que sale). Para un trabajo con despiece y plano usá "Nuevo trabajo".</p>
      </section>

      <section className="surface p-5">
        <h3 className="text-[15px] font-semibold text-z-ink mb-3">Guardar como cotización</h3>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label className="grid gap-1 text-[13px]">Cliente
            <select value={cli.id} onChange={e => setCli(c => ({ ...c, id: e.target.value }))}>
              <option value="">Cliente nuevo…</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select></label>
          {!cli.id && <label className="grid gap-1 text-[13px]">Nombre<input value={cli.nombre} onChange={e => setCli(c => ({ ...c, nombre: e.target.value }))} /></label>}
          {!cli.id && <label className="grid gap-1 text-[13px]">Teléfono (WhatsApp)<input value={cli.telefono} onChange={e => setCli(c => ({ ...c, telefono: e.target.value }))} /></label>}
          <label className="grid gap-1 text-[13px]">Trabajo<input value={trabajo} onChange={e => setTrabajo(e.target.value)} placeholder="Ej.: Cocina en L 3,20 m" /></label>
          <label className="grid gap-1 text-[13px]">Tipo
            <select value={tipo} onChange={e => setTipo(e.target.value)}>{TIPOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button className="btn btn-primary" disabled={!puedeGuardar || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar en Cotizado'}</button>
          {msg && <span className="text-[13px]" style={{ color: msg.startsWith('No se pudo') ? 'var(--z-error)' : 'var(--z-text-2)' }}>{msg}</span>}
        </div>
      </section>
    </div>
  )
}

export function ListaPrecios() {
  const [ver, setVer] = useState(0)
  const { pl, pend } = useListaPrecios(ver)
  const [nuevo, setNuevo] = useState({}), [pct, setPct] = useState(''), [motivo, setMotivo] = useState(''), [msg, setMsg] = useState(''), [enviando, setEnviando] = useState(false)
  const set = (clave, k, v) => setNuevo(n => ({ ...n, [clave]: { ...(n[clave] || {}), [k]: v } }))
  function aplicarPct() {
    const f = 1 + Number(pct) / 100
    if (!Number(pct)) return
    setNuevo(n => { const m = { ...n }; pl.filter(p => p.precio_unidad).forEach(p => { m[p.clave] = { ...(m[p.clave] || {}), precio_unidad: String(Math.round(p.precio_unidad * f / 1000) * 1000) } }); return m })
    if (!motivo) setMotivo(`Ajuste general ${pct} %`)
  }
  const cambios = pl.map(p => {
    const n = nuevo[p.clave] || {}, c = { clave: p.clave }
    if (n.precio_unidad !== undefined && n.precio_unidad !== '' && Number(n.precio_unidad) !== Number(p.precio_unidad)) c.precio_unidad = Number(n.precio_unidad)
    if (n.minimo !== undefined && n.minimo !== '' && Number(n.minimo) !== Number(p.minimo)) c.minimo = Number(n.minimo)
    return c
  }).filter(c => Object.keys(c).length > 1)
  async function proponer() {
    setEnviando(true); setMsg('')
    const { error } = await supabase.rpc('cotiz_proponer_precios', { p_cambios: cambios, p_motivo: motivo || null })
    setEnviando(false)
    if (error) { setMsg('No se pudo: ' + error.message); return }
    setMsg('Quedó como propuesta de Nogal. Se aplica cuando Martín la apruebe (en la Oficina o en Alfred).'); setNuevo({}); setPct(''); setMotivo(''); setVer(v => v + 1)
  }
  return (
    <section className="surface overflow-hidden">
      <div className="px-5 pt-4 pb-3">
        <h3 className="text-[15px] font-semibold text-z-ink">Lista de precios por plantilla</h3>
        <p className="text-[12.5px] text-z-ink-3 mt-1">Sin IVA, cliente final. Cambiar un precio no lo aplica: arma una propuesta para que Martín la apruebe.</p>
      </div>
      <div className="overflow-auto border-t border-z-line">
        <table>
          <thead><tr><th>Plantilla</th><th style={{ textAlign: 'right' }}>Precio vigente</th><th style={{ textAlign: 'right' }}>Mínimo</th><th>Esperando aprobación</th><th>Nuevo precio</th><th>Nuevo mínimo</th></tr></thead>
          <tbody>
            {pl.map(p => (
              <tr key={p.clave}>
                <td style={{ maxWidth: 320 }}><div className="font-semibold text-z-ink">{p.nombre}</div>
                  <div className="text-[12px] text-z-ink-3">{p.fuente || p.descripcion}</div></td>
                <td className="text-right whitespace-nowrap">{p.precio_unidad ? <>{$(p.precio_unidad)}<div className="text-[11.5px] text-z-ink-3">por {UNIDAD[p.unidad]}</div></> : <span className="text-z-ink-4">sin precio</span>}</td>
                <td className="text-right whitespace-nowrap">{p.minimo ? $(p.minimo) : '—'}</td>
                <td className="whitespace-nowrap text-[13px]">{pend[p.clave] ? <span className="badge badge-warning">{pend[p.clave].precio_unidad ? $(pend[p.clave].precio_unidad) : ''}{pend[p.clave].minimo != null ? ` mín. ${$(pend[p.clave].minimo)}` : ''}</span> : <span className="text-z-ink-4">—</span>}</td>
                <td><input type="number" min="0" step="1000" style={{ width: 130 }} value={nuevo[p.clave]?.precio_unidad ?? ''} onChange={e => set(p.clave, 'precio_unidad', e.target.value)} aria-label={`Nuevo precio de ${p.nombre}`} /></td>
                <td><input type="number" min="0" step="1000" style={{ width: 120 }} value={nuevo[p.clave]?.minimo ?? ''} onChange={e => set(p.clave, 'minimo', e.target.value)} aria-label={`Nuevo mínimo de ${p.nombre}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-4 border-t border-z-line grid gap-3">
        <div className="flex flex-wrap gap-2 items-center text-[13px]">
          <span>Actualizar todos los precios vigentes</span>
          <input type="number" step="1" value={pct} onChange={e => setPct(e.target.value)} style={{ width: 80 }} aria-label="Porcentaje de ajuste" />%
          <button className="btn btn-secondary btn-sm" onClick={aplicarPct} disabled={!Number(pct)}>Calcular</button>
        </div>
        <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo (ej.: aumento de placas de diciembre)" aria-label="Motivo del cambio" />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" disabled={!cambios.length || enviando} onClick={proponer}>{enviando ? 'Enviando…' : `Proponer ${cambios.length || ''} cambio${cambios.length === 1 ? '' : 's'}`}</button>
          {msg && <span className="text-[13px]" style={{ color: msg.startsWith('No se pudo') ? 'var(--z-error)' : 'var(--z-text-2)' }}>{msg}</span>}
        </div>
      </div>
    </section>
  )
}
