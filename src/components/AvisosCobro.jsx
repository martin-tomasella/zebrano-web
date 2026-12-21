import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Icon } from './Layout'

// Avisos de primera línea (orden #22): señas y cobros pendientes con monto y días de atraso, arriba en el Inicio y en la Oficina.
// Datos de avisos_cobro() (solo admin, gestión y ventas; a otros roles no les llega nada). Sin monto o sin fecha se dice, no se inventa.
const money = n => '$' + Math.round(n).toLocaleString('es-AR')

export default function AvisosCobro({ className = 'surface', style }) {
  const [items, setItems] = useState([])
  const navigate = useNavigate()
  useEffect(() => {
    let vivo = true
    supabase.rpc('avisos_cobro').then(({ data }) => { if (vivo) setItems(Array.isArray(data) ? data : []) })
    return () => { vivo = false }
  }, [])
  if (!items.length) return null
  const total = items.reduce((s, a) => s + Number(a.monto || 0), 0)
  const sinMonto = items.filter(a => a.monto == null).length
  return (
    <section className={className} aria-label="Señas y cobros pendientes" style={{ padding: '12px 16px', borderLeft: '4px solid var(--z-error)', borderRadius: 14, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <Icon name="payments" size={18} color="var(--z-error)" />
        <strong style={{ fontSize: 15 }}>Señas y cobros pendientes · {items.length}</strong>
        <span style={{ fontSize: 12.5, color: 'var(--z-text-2)' }}>
          {total > 0 ? `${money(total)} a cobrar` : ''}{total > 0 && sinMonto ? ' · ' : ''}{sinMonto ? `${sinMonto} sin monto cargado` : ''}
        </span>
        <button type="button" className="btn btn-quiet btn-sm" style={{ marginLeft: 'auto' }} onClick={() => navigate('/proyectos')}>Ver proyectos</button>
      </div>
      <ul style={{ display: 'grid', gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
        {items.slice(0, 6).map((a, i) => (
          <li key={`${a.tipo}${a.proyecto_id}${i}`} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 13.5 }}>
            <span className={`badge ${a.tipo === 'sena' ? 'badge-warning' : 'badge-error'}`} style={{ minWidth: 56, justifyContent: 'center' }}>{a.tipo === 'sena' ? 'Seña' : 'Cobro'}</span>
            <span style={{ flex: '1 1 200px', minWidth: 0 }}><strong>{a.cliente || 'Sin cliente'}</strong> <span style={{ color: 'var(--z-text-2)' }}>{a.nombre}</span></span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{a.monto == null ? <span style={{ color: 'var(--z-text-3)', fontWeight: 500 }}>sin monto cargado</span> : money(a.monto)}</strong>
            <span style={{ color: a.dias_atraso > 0 ? 'var(--z-error)' : 'var(--z-text-3)', fontSize: 12.5, whiteSpace: 'nowrap' }}>
              {a.dias_atraso == null ? (a.tipo === 'sena' ? 'sin fecha de aprobación' : 'sin fecha de entrega') : `${a.dias_atraso} día${a.dias_atraso === 1 ? '' : 's'} de atraso`}
            </span>
          </li>
        ))}
        {items.length > 6 && <li style={{ fontSize: 12.5, color: 'var(--z-text-3)' }}>y {items.length - 6} más</li>}
      </ul>
    </section>
  )
}
