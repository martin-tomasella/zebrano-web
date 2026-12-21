import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { Icon } from './Layout'

// Tablero del embudo (orden #22): consultas y cotizaciones abiertas con monto, antigüedad, etapa, próximo seguimiento y probabilidad
// de cierre (editable por admin, gestión y ventas), con el total ponderado en pesos y en dólares (oficial BCRA del último día cargado).
// Datos: vista embudo_cotizaciones; la probabilidad se guarda con embudo_set_probabilidad (vacío = vuelve a la de la etapa).
const money = n => n == null ? '—' : '$' + Math.round(n).toLocaleString('es-AR')
const usd = n => 'USD ' + Math.round(n).toLocaleString('es-AR')
const fecha = d => d ? new Date(d + 'T12:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) : '—'
const TONO = { Consulta: 'badge-info', Cotizado: 'badge-primary', Frío: 'badge-error', Histórico: '' }

export default function EmbudoCotizaciones() {
  const { profile } = useAuth()
  const edita = ['admin', 'gestion', 'ventas'].includes(profile?.rol)
  const [filas, setFilas] = useState(null), [dolar, setDolar] = useState(null), [err, setErr] = useState('')
  const cargar = useCallback(async () => {
    const [{ data, error }, { data: tc }] = await Promise.all([
      supabase.from('embudo_cotizaciones').select('*').order('ponderado', { ascending: false }),
      supabase.from('tipos_cambio').select('oficial_venta,fecha').not('oficial_venta', 'is', null).order('fecha', { ascending: false }).limit(1),
    ])
    setErr(error?.message || ''); setFilas(data || []); setDolar(tc?.[0] || null)
  }, [])
  useEffect(() => { cargar() }, [cargar])

  async function guardar(f, valor) {
    const v = valor === '' ? null : Math.max(0, Math.min(100, Math.round(Number(valor))))
    if (v === (f.probabilidad_editada ? f.probabilidad : null)) return
    const { error } = await supabase.rpc('embudo_set_probabilidad', { p_ref_tipo: f.ref_tipo, p_ref_id: f.ref_id, p_probabilidad: v })
    if (error) setErr('No se pudo guardar la probabilidad: ' + error.message); else cargar()
  }

  const total = (filas || []).reduce((s, f) => s + Number(f.monto || 0), 0)
  const pond = (filas || []).reduce((s, f) => s + Number(f.ponderado || 0), 0)
  return (
    <section className="surface overflow-hidden flex flex-col" aria-label="Embudo de cotizaciones">
      <div className="flex items-center gap-3 px-5 pt-4 pb-3 flex-wrap">
        <h3 className="text-[15px] font-semibold text-z-ink">Embudo de cotizaciones abiertas</h3>
        {filas && <span className="text-[12.5px] text-z-ink-3">{filas.length} abiertas · {money(total)}</span>}
        <div className="ml-auto text-right">
          <div className="text-[12px] text-z-ink-3">Total ponderado por probabilidad</div>
          <div className="text-[20px] font-[650] text-z-ink" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {filas ? money(pond) : '…'}{filas && dolar ? <span className="text-[13px] text-z-ink-3 font-medium"> · {usd(pond / dolar.oficial_venta)}</span> : null}
          </div>
        </div>
      </div>
      {err && <div className="px-5 pb-2 text-[13px]" style={{ color: 'var(--z-error)' }}>{err}</div>}
      {!filas ? <div className="px-5 pb-5"><div className="z-skeleton h-[120px]" /></div>
        : !filas.length ? <div className="px-5 pb-5 text-[13px] text-z-ink-3">No hay consultas ni cotizaciones abiertas.</div>
        : <div className="overflow-auto max-h-[420px] border-t border-z-line">
          <table>
            <thead className="sticky top-0 z-10"><tr>
              <th>Cliente y trabajo</th><th>Etapa</th><th style={{ textAlign: 'right' }}>Monto</th><th style={{ textAlign: 'right' }}>Antigüedad</th>
              <th>Próximo seguimiento</th><th style={{ textAlign: 'right' }}>Probabilidad</th><th style={{ textAlign: 'right' }}>Ponderado</th>
            </tr></thead>
            <tbody>
              {filas.map(f => (
                <tr key={f.ref_tipo + f.ref_id}>
                  <td style={{ maxWidth: 300 }}>
                    <div className="font-semibold text-z-ink truncate">{f.cliente || 'Sin cliente'}</div>
                    <div className="text-[12.5px] text-z-ink-3 truncate">{f.trabajo || f.tipo_trabajo || '—'}</div>
                  </td>
                  <td className="whitespace-nowrap"><span className={`badge ${TONO[f.etapa] ?? 'badge-warning'}`}>{f.etapa}</span>
                    {f.seg_pendientes > 0 && <div className="text-[11.5px] text-z-ink-3 mt-1">Seguimiento esperando tu dale</div>}</td>
                  <td className="text-right font-semibold text-z-ink whitespace-nowrap">{f.monto == null ? <span className="text-z-ink-4 font-normal">sin monto</span> : money(f.monto)}</td>
                  <td className="text-right whitespace-nowrap">{f.dias} d<div className="text-[11.5px] text-z-ink-3">desde {fecha(f.desde)}</div></td>
                  <td className="whitespace-nowrap">{f.proximo_seguimiento ? fecha(f.proximo_seguimiento) : <span className="text-z-ink-4">{f.ultimo_paso >= 10 ? 'Hechos los 3' : 'Sin seguimiento automático'}</span>}</td>
                  <td className="text-right whitespace-nowrap">
                    {edita ? <label className="inline-flex items-center gap-1">
                      <input key={f.probabilidad + String(f.probabilidad_editada)} type="number" min="0" max="100" step="5" defaultValue={f.probabilidad}
                        onBlur={e => guardar(f, e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
                        aria-label={`Probabilidad de cierre de ${f.cliente || 'la cotización'}`} style={{ width: 64, textAlign: 'right', padding: '4px 6px' }} />%
                    </label> : `${f.probabilidad}%`}
                    <div className="text-[11.5px] text-z-ink-3">{f.probabilidad_editada ? 'editada' : 'por etapa'}</div>
                  </td>
                  <td className="text-right whitespace-nowrap">{money(f.ponderado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      <div className="px-5 py-2 text-[12px] text-z-ink-3 flex items-center gap-1 flex-wrap border-t border-z-line">
        <Icon name="info" size={14} />Probabilidad por etapa: consulta 10 %, cotizado hasta 10 días 30 %, hasta 30 días 20 %, más viejo o histórico 5 %. Borrá el número para volver a la de la etapa.
        {dolar && <span>Dólar oficial {money(dolar.oficial_venta)} ({fecha(dolar.fecha)}).</span>}
      </div>
    </section>
  )
}

// Negocio del año: cobrado y vendido solo con registros reales (negocio_resumen, admin y gestión). Sin registros: "sin datos".
export function NegocioResumen() {
  const [n, setN] = useState(undefined)
  useEffect(() => { supabase.rpc('negocio_resumen').then(({ data }) => setN(data || null)) }, [])
  if (!n) return null
  const dato = v => v == null ? <span className="text-z-ink-3 font-medium text-[15px]">sin datos</span>
    : <>{money(v)}{n.dolar ? <span className="text-[12.5px] text-z-ink-3 font-medium"> · {usd(v / n.dolar)}</span> : null}</>
  return (
    <section className="surface px-5 py-3 flex flex-wrap gap-x-8 gap-y-2 items-center" aria-label={`Negocio ${n.anio}`}>
      <strong className="text-[14px] text-z-ink">Negocio {n.anio}</strong>
      <div><div className="text-[12px] text-z-ink-3">Cobrado</div><div className="text-[18px] font-[650] text-z-ink">{dato(n.cobrado_ars)}</div>
        <div className="text-[11.5px] text-z-ink-3">{n.cobros} cobro{n.cobros === 1 ? '' : 's'} registrado{n.cobros === 1 ? '' : 's'}</div></div>
      <div><div className="text-[12px] text-z-ink-3">Vendido (aprobado)</div><div className="text-[18px] font-[650] text-z-ink">{dato(n.vendido_ars)}</div>
        <div className="text-[11.5px] text-z-ink-3">{n.ventas} venta{n.ventas === 1 ? '' : 's'}{n.ventas_sin_monto ? `, ${n.ventas_sin_monto} sin monto` : ''}</div></div>
      <div className="text-[12px] text-z-ink-3 basis-full sm:basis-auto sm:ml-auto max-w-[360px]">Sale de los cobros cargados en Proyectos, Mercado Pago y Finanzas. Sin registros no se muestra $0: se muestra "sin datos".</div>
    </section>
  )
}
