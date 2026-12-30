import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { authFetch } from '../lib/authFetch';
import { Layout, Topbar, PageContent, Icon } from '../components/Layout';
import { Badge, EmptyState, Spinner, KpiCard } from '../components/ui';
import { Necesidades, Stock } from '../components/StockCompras';

const $ = n => n == null ? '—' : '$' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const usd = n => n == null ? '—' : 'US$' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = d => d ? new Date(d + 'T12:00').toLocaleDateString('es-AR') : '—';
const ESTADOS = [['pendiente', 'Por revisar', 'warning'], ['confirmada', 'Confirmadas', 'success'], ['descartada', 'Descartadas', 'neutral']];

export default function Compras() {
  const [tab, setTab] = useState('facturas');
  const [facturas, setFacturas] = useState([]);
  const [precios, setPrecios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState('todas');
  const [abierta, setAbierta] = useState(null);
  const [subiendo, setSubiendo] = useState(null); // {hechas, total, actual}
  const [toast, setToast] = useState(null);
  const [q, setQ] = useState('');
  const input = useRef();

  const cargar = useCallback(async () => {
    const [{ data: f }, { data: p }] = await Promise.all([
      supabase.from('facturas_compra').select('id,fecha,tipo_comprobante,punto_venta,numero,total,neto_gravado,estado,a_nombre_de,alertas,comprador_nombre,created_at,drive_url,auto_confirmada,proveedores(nombre),proyectos(nombre,clientes(nombre),ordenes_trabajo(numero_ot))').order('created_at', { ascending: false }).limit(500),
      supabase.from('precios_vigentes').select('*').order('categoria'),
    ]);
    setFacturas(f || []); setPrecios(p || []); setLoading(false);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); }, [toast]);

  const subir = async files => {
    files = [...files]; if (!files.length) return;
    const errores = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setSubiendo({ hechas: i, total: files.length, actual: file.name });
      const limpio = file.name.normalize('NFD').replace(/[^\w.-]+/g, '_');
      const path = `erp/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${limpio}`;
      const { error: eUp } = await supabase.storage.from('facturas').upload(path, file, { contentType: file.type });
      if (eUp) { errores.push(`${file.name}: ${eUp.message}`); continue; }
      const { data, error } = await supabase.functions.invoke('zebrano-facturas', { body: { archivo_path: path } });
      if (error || !data?.ok) {
        let msg = data?.error || error?.message;
        try { msg = (await error?.context?.json())?.error || msg; } catch (_) {}
        errores.push(`${file.name}: ${msg}`);
      }
    }
    setSubiendo(null); await cargar(); setFiltro('todas');
    setToast(errores.length ? { tone: 'danger', text: errores.join(' · ') } : { tone: 'success', text: `${files.length} factura(s) leída(s). Revisalas y confirmá.` });
  };

  // Facturas con más de un día sin copia: el permiso de Google venció (facturas-drive reintenta todos los días).
  const sinDrive = facturas.filter(f => f.estado !== 'descartada' && !f.drive_url && Date.now() - new Date(f.created_at) > 864e5).length;
  const conectarDrive = async () => {
    const w = window.open('', '_blank'); // se abre antes del await para que el navegador no lo bloquee
    const r = await authFetch(`${process.env.REACT_APP_SUPABASE_URL}/functions/v1/google-oauth-callback`, { method: 'POST' }).then(x => x.json()).catch(() => ({}));
    if (r.url && w) { w.location = r.url; return; }
    w?.close();
    setToast({ tone: 'danger', text: r.url ? 'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes y probá de nuevo.' : r.error || 'No se pudo iniciar la conexión con Google.' });
  };

  const conteo = useMemo(() => Object.fromEntries(ESTADOS.map(([k]) => [k, facturas.filter(f => f.estado === k).length])), [facturas]);
  const lista = facturas.filter(f => (filtro === 'todas' ? f.estado !== 'descartada' : f.estado === filtro) && (!q || `${f.proveedores?.nombre} ${f.numero} ${f.comprador_nombre}`.toLowerCase().includes(q.toLowerCase())));
  const preciosF = precios.filter(p => !q || `${p.nombre} ${p.categoria}`.toLowerCase().includes(q.toLowerCase()));
  const mes = new Date().toISOString().slice(0, 7);
  const compradoMes = facturas.filter(f => f.estado === 'confirmada' && (f.fecha || '').startsWith(mes)).reduce((s, f) => s + Number(f.neto_gravado || 0), 0);
  const subas = precios.filter(p => p.variacion_pct > 0).length;

  return (
    <Layout>
      <Topbar title="Compras" subtitle="Facturas de proveedores y precios de insumos"
        actions={<>
          <input ref={input} type="file" multiple accept="application/pdf,image/*" hidden onChange={e => { subir(e.target.files); e.target.value = ''; }} />
          <button className="btn btn-primary" onClick={() => input.current.click()} disabled={!!subiendo}><Icon name="upload_file" />Cargar facturas</button>
        </>} />
      <PageContent>
        {sinDrive > 0 && <div role="alert" className="card flex flex-wrap items-center gap-3 mb-5 p-4">
          <Icon name="cloud_off" /><span className="flex-1 min-w-[220px]">{sinDrive === 1 ? 'Hay 1 factura' : `Hay ${sinDrive} facturas`} sin copia en Google Drive. Reconectá la cuenta y se suben solas en el próximo reintento (todos los días a las 19:15).</span>
          <button className="btn btn-secondary btn-sm" onClick={conectarDrive}><Icon name="add_to_drive" />Reconectar Google Drive</button>
        </div>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
          <KpiCard label="Por revisar" value={conteo.pendiente || 0} icon="pending_actions" tone="warning" onClick={() => { setTab('facturas'); setFiltro('pendiente'); }} />
          <KpiCard label="Comprado este mes (neto)" value={$(compradoMes)} icon="shopping_cart" />
          <KpiCard label="Insumos con suba" value={subas} detail={`de ${precios.length} insumos`} icon="trending_up" tone="danger" onClick={() => setTab('precios')} />
        </div>

        <Dropzone onFiles={subir} subiendo={subiendo} />

        <div className="flex flex-wrap items-center gap-3 my-4">
          <div className="z-seg" role="group" aria-label="Vista">
            <button aria-pressed={tab === 'facturas'} onClick={() => setTab('facturas')}>Facturas</button>
            <button aria-pressed={tab === 'precios'} onClick={() => setTab('precios')}>Precios vigentes</button>
            <button aria-pressed={tab === 'resumen'} onClick={() => setTab('resumen')}>Totales e impuestos</button>
            <button aria-pressed={tab === 'ordenes'} onClick={() => setTab('ordenes')}>Costo por orden</button>
            <button aria-pressed={tab === 'necesidades'} onClick={() => setTab('necesidades')}>Necesidades de OT</button>
            <button aria-pressed={tab === 'stock'} onClick={() => setTab('stock')}>Stock</button>
          </div>
          {tab === 'facturas' && <button className="z-chip" aria-pressed={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas <span className="z-chip-count">{facturas.filter(f => f.estado !== 'descartada').length}</span></button>}
          {tab === 'facturas' && ESTADOS.map(([k, l]) => (
            <button key={k} className="z-chip" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{l} <span className="z-chip-count">{conteo[k] || 0}</span></button>
          ))}
          <input className="ml-auto max-w-[260px]" placeholder="Buscar…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar" />
        </div>

        {loading ? <Spinner /> : tab === 'necesidades' ? <Necesidades /> : tab === 'stock' ? <Stock /> : tab === 'resumen' ? <Resumen /> : tab === 'ordenes' ? <CostoOrdenes /> : tab === 'facturas' ? (
          <div className="card overflow-auto">
            <table className="w-full">
              <thead><tr><th>Fecha</th><th>Proveedor</th><th>Comprobante</th><th>A nombre de</th><th>Orden</th><th>Estado</th><th className="text-right">Total</th><th>Alertas</th></tr></thead>
              <tbody>
                {lista.length === 0 ? <tr><td colSpan={8}><EmptyState icon="receipt_long" title="No hay facturas acá">Subí PDFs o fotos de facturas: Zebrano las lee y te las deja para revisar.</EmptyState></td></tr>
                  : lista.map(f => (
                    <tr key={f.id} onClick={() => setAbierta(f.id)} className="cursor-pointer">
                      <td>{fecha(f.fecha)}</td>
                      <td className="font-medium text-z-ink">{f.proveedores?.nombre || '—'}</td>
                      <td className="tabular-nums">{f.tipo_comprobante} {f.punto_venta}-{f.numero}</td>
                      <td>{f.a_nombre_de === 'cliente' ? <Badge tone="info">Cliente · {f.comprador_nombre}</Badge> : <Badge tone="neutral">Zebrano</Badge>}</td>
                      <td>{f.proyectos ? <span className="text-z-ink">{(f.proyectos.ordenes_trabajo || []).map(o => o.numero_ot).join(', ') || 'Sin OT'} · {f.proyectos.clientes?.nombre || f.proyectos.nombre}</span> : <span className="text-z-ink-3">Sin asignar</span>}</td>
                      <td><Badge tone={f.estado === 'confirmada' ? 'success' : f.estado === 'pendiente' ? 'warning' : 'neutral'}>{f.estado === 'pendiente' ? 'Por revisar' : f.estado === 'confirmada' ? 'Confirmada' : 'Descartada'}</Badge></td>
                      <td className="text-right tabular-nums font-medium text-z-ink">{$(f.total)}</td>
                      <td className="whitespace-nowrap">{f.alertas?.length ? <Badge tone="warning">{f.alertas.length}</Badge> : <Icon name="check" size={18} color="rgb(var(--z-success-c))" />}{f.auto_confirmada && <span title="Confirmada automáticamente: los números cerraban"><Icon name="bolt" size={17} color="rgb(var(--z-ink-3-c))" /></span>}{f.drive_url && <Icon name="add_to_drive" size={17} color="rgb(var(--z-ink-3-c))" />}</td>
                    </tr>))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="card overflow-auto">
            <table className="w-full">
              <thead><tr><th>Insumo</th><th>Categoría</th><th>Unidad</th><th className="text-right">Neto ARS</th><th className="text-right">USD</th><th className="text-right">Var.</th><th>Fuente</th><th>Fecha</th></tr></thead>
              <tbody>
                {preciosF.map(p => (
                  <tr key={p.insumo_id}>
                    <td className="font-medium text-z-ink">{p.nombre}</td><td>{p.categoria}</td><td>{p.unidad}</td>
                    <td className="text-right tabular-nums">{$(p.precio_neto)}</td>
                    <td className="text-right tabular-nums">{usd(p.precio_usd)}</td>
                    <td className="text-right tabular-nums" style={{ color: p.variacion_pct > 0 ? 'rgb(var(--z-danger-c))' : p.variacion_pct < 0 ? 'rgb(var(--z-success-c))' : undefined }}>{p.variacion_pct != null ? `${p.variacion_pct > 0 ? '+' : ''}${p.variacion_pct}%` : '—'}</td>
                    <td><Badge tone={p.fuente === 'factura' ? 'success' : 'neutral'}>{p.fuente === 'factura' ? 'Factura' : 'Lista Excel'}</Badge></td>
                    <td>{fecha(p.fecha_precio)}</td>
                  </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </PageContent>

      {abierta && <Revision id={abierta} onClose={() => setAbierta(null)} onDone={msg => { setAbierta(null); setToast({ tone: 'success', text: msg }); cargar(); }} />}
      {toast && (
        <div role="status" className="z-pop fixed bottom-5 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-3 rounded-lg px-4 py-3 shadow-z-lg text-[13.5px] max-w-[90vw]"
          style={{ background: 'rgb(var(--z-ink-c))', color: 'rgb(var(--z-surface-c))' }}>
          <Icon name={toast.tone === 'danger' ? 'error' : 'check_circle'} size={18} color={toast.tone === 'danger' ? 'rgb(var(--z-danger-c))' : 'rgb(var(--z-nav-accent-c))'} />
          {toast.text}
        </div>
      )}
    </Layout>
  );
}

function Dropzone({ onFiles, subiendo }) {
  const [over, setOver] = useState(false);
  return (
    <div onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); if (!subiendo) onFiles(e.dataTransfer.files); }}
      className="rounded-lg border-2 border-dashed px-5 py-4 flex items-center gap-3 text-[13.5px] transition-colors"
      style={{ borderColor: over ? 'rgb(var(--z-primary-c))' : 'var(--z-line)', background: over ? 'rgb(var(--z-primary-c) / 0.06)' : 'var(--z-subtle)' }}>
      {subiendo ? <>
        <div className="w-5 h-5 rounded-full border-2 border-z-line border-t-z-primary animate-spin" />
        <span>Leyendo {subiendo.hechas + 1} de {subiendo.total}: <b>{subiendo.actual}</b> (≈20 s por factura)</span>
      </> : <>
        <Icon name="move_to_inbox" size={22} color="rgb(var(--z-ink-3-c))" />
        <span className="text-z-ink-3">Arrastrá acá PDFs, fotos o escaneos de facturas. Zebrano lee proveedor, renglones, precios e impuestos.</span>
      </>}
    </div>
  );
}

function Revision({ id, onClose, onDone }) {
  const [f, setF] = useState(null);
  const [items, setItems] = useState([]);
  const [insumos, setInsumos] = useState([]);
  const [proyectos, setProyectos] = useState([]);
  const [nuevaOrden, setNuevaOrden] = useState(null);
  const [url, setUrl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflictos, setConflictos] = useState(null); // mismo insumo con precio de otro proveedor: preguntar cuál tomar

  useEffect(() => {
    (async () => {
      const [{ data: fa }, { data: it }, { data: ins }, { data: pr }] = await Promise.all([
        supabase.from('facturas_compra').select('*, proveedores(nombre,cuit)').eq('id', id).single(),
        supabase.from('facturas_compra_items').select('*').eq('factura_id', id).order('orden'),
        supabase.from('insumos').select('id,nombre,categoria,unidad').eq('activo', true).order('nombre'),
        supabase.from('proyectos').select('id, nombre, estado, clientes(nombre), ordenes_trabajo(numero_ot)').not('estado', 'in', '(cancelado)').order('created_at', { ascending: false }).limit(200),
      ]);
      setF(fa); setItems(it || []); setInsumos(ins || []); setProyectos(pr || []);
      if (fa?.archivo_path) { const { data } = await supabase.storage.from('facturas').createSignedUrl(fa.archivo_path, 3600); setUrl(data?.signedUrl); }
    })();
  }, [id]);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);

  const setItem = (i, k, v) => { if (k === 'insumo_id') setConflictos(null); setItems(xs => xs.map((x, j) => j === i ? { ...x, [k]: v } : x)); };
  const nuevoInsumo = async i => {
    const it = items[i];
    const nombre = window.prompt('Nombre del insumo nuevo', it.descripcion); if (!nombre) return;
    const { data, error } = await supabase.from('insumos').insert({ nombre, categoria: 'Otros', unidad: it.unidad || 'unidad', proveedor_id: f.proveedor_id, origen: 'factura' }).select('id,nombre,categoria,unidad').single();
    if (error) { setError(error.message); return; }
    setInsumos(xs => [...xs, data].sort((a, b) => a.nombre.localeCompare(b.nombre))); setItem(i, 'insumo_id', data.id);
  };

  const crearOrden = async () => {
    if (!nuevaOrden.cliente.trim() || !nuevaOrden.descripcion.trim()) { setError('Completá cliente y trabajo'); return; }
    setError('');
    const { data, error } = await supabase.rpc('crear_orden', { p_cliente: nuevaOrden.cliente.trim(), p_descripcion: nuevaOrden.descripcion.trim(), p_valor: nuevaOrden.valor ? Number(nuevaOrden.valor) : null });
    if (error) { setError(error.message); return; }
    const { data: pr } = await supabase.from('proyectos').select('id, nombre, estado, clientes(nombre), ordenes_trabajo(numero_ot)').not('estado', 'in', '(cancelado)').order('created_at', { ascending: false }).limit(200);
    setProyectos(pr || []); setF(x => ({ ...x, proyecto_id: data.proyecto_id })); setNuevaOrden(null);
    await supabase.from('facturas_compra').update({ proyecto_id: data.proyecto_id }).eq('id', id);
  };

  const guardar = async confirmar => {
    setSaving(true); setError('');
    const { error: e1 } = await supabase.from('facturas_compra').update({ a_nombre_de: f.a_nombre_de, proyecto_id: f.proyecto_id || null, notas: f.notas, fecha: f.fecha }).eq('id', id);
    const res = await Promise.all(items.map(it => supabase.from('facturas_compra_items').update({ insumo_id: it.insumo_id || null, precio_neto_unit: it.precio_neto_unit, cantidad: it.cantidad }).eq('id', it.id)));
    const e2 = res.find(r => r.error)?.error;
    let e3 = null;
    if (!e1 && !e2 && confirmar && conflictos === null) {
      const { data: cs } = await supabase.rpc('conflictos_proveedor', { p_factura: id });
      if (cs?.length) { setSaving(false); setConflictos(cs.map(c => ({ ...c, eleccion: 'nuevo' }))); return; }
    }
    if (!e1 && !e2 && confirmar && conflictos?.length) {
      const r2 = await Promise.all(conflictos.map(c => supabase.from('insumos').update({ proveedor_preferido_id: c.eleccion === 'nuevo' ? f.proveedor_id : c.eleccion === 'vigente' ? c.proveedor_vigente_id : null }).eq('id', c.insumo_id)));
      e3 = r2.find(r => r.error)?.error || null;
    }
    if (!e1 && !e2 && !e3 && confirmar) ({ error: e3 } = await supabase.rpc('confirmar_factura', { p_factura: id }));
    setSaving(false);
    const err = e1 || e2 || e3;
    if (err) { setError(err.message); return; }
    onDone(confirmar ? 'Factura confirmada: los precios ya alimentan el cotizador' : 'Cambios guardados');
  };
  const descartar = async () => {
    if (!window.confirm('¿Descartar esta factura? Sus precios no se usarán.')) return;
    const { error } = await supabase.from('facturas_compra').update({ estado: 'descartada' }).eq('id', id);
    if (error) setError(error.message); else onDone('Factura descartada');
  };

  const sinInsumo = items.filter(i => !i.insumo_id).length;
  return (
    <div className="z-drawer-wrap" onMouseDown={onClose}>
      <div className="z-drawer" style={{ width: 'min(880px, 100vw)' }} onMouseDown={e => e.stopPropagation()} role="dialog" aria-label="Revisar factura">
        <div className="z-drawer-head">
          <h2 className="text-[17px] flex-1 truncate">{f ? `${f.proveedores?.nombre || 'Proveedor'} · ${f.tipo_comprobante || ''} ${f.punto_venta || ''}-${f.numero || ''}` : 'Factura'}</h2>
          {f?.drive_url && <a className="btn btn-secondary btn-sm" href={f.drive_url} target="_blank" rel="noreferrer"><Icon name="add_to_drive" />En Drive</a>}
          {url && <a className="btn btn-secondary btn-sm" href={url} target="_blank" rel="noreferrer"><Icon name="open_in_new" />Ver original</a>}
          <button type="button" className="btn btn-quiet btn-icon" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
        </div>
        {!f ? <Spinner /> : <>
          <div className="z-drawer-body grid gap-5">
            {f.alertas?.length > 0 && (
              <div className="rounded-lg px-4 py-3 text-[13px] grid gap-1" style={{ background: 'rgb(var(--z-warning-c) / 0.1)', border: '1px solid rgb(var(--z-warning-c) / 0.3)' }}>
                {f.alertas.map((a, i) => <div key={i} className="flex gap-2"><Icon name="warning" size={16} color="rgb(var(--z-warning-c))" />{a}</div>)}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
              <Dato l="CUIT proveedor" v={f.proveedores?.cuit} />
              <div className="z-field"><label>Fecha</label><input type="date" value={f.fecha || ''} onChange={e => setF({ ...f, fecha: e.target.value })} disabled={f.estado !== 'pendiente'} /></div>
              <Dato l="CAE" v={f.cae} />
              <Dato l="Condición de pago" v={f.condicion_pago} />
              <Dato l="Neto gravado" v={$(f.neto_gravado)} />
              <Dato l="IVA" v={$(Number(f.iva_21 || 0) + Number(f.iva_105 || 0))} />
              <Dato l="Percepciones" v={$(f.percepciones)} />
              {Number(f.otros_impuestos) > 0 && <Dato l="Otros impuestos" v={$(f.otros_impuestos)} />}
              <Dato l="Total" v={<b className="text-z-ink">{$(f.total)}</b>} />
              <Dato l="Dólar BCRA del día" v={f.tc_usd ? $(f.tc_usd) : '—'} />
              <div className="z-field"><label>Comprada a nombre de</label>
                <select value={f.a_nombre_de} onChange={e => setF({ ...f, a_nombre_de: e.target.value })} disabled={f.estado !== 'pendiente'}>
                  <option value="zebrano">Zebrano (VETCOM SAS)</option><option value="cliente">Cliente ({f.comprador_nombre || '?'})</option>
                </select></div>
              <div className="z-field col-span-2"><label>Orden de trabajo / proyecto</label>
                <select value={f.proyecto_id || ''} onChange={e => setF({ ...f, proyecto_id: e.target.value })}>
                  <option value="">Stock general / sin asignar</option>
                  {proyectos.map(p => <option key={p.id} value={p.id}>{(p.ordenes_trabajo || []).map(o => o.numero_ot).join(', ') || 'Sin OT'} · {p.clientes?.nombre || p.nombre || 'Sin nombre'} · {p.estado}</option>)}
                </select>
                <span className="text-[12px] text-z-ink-3 mt-1 block">Se puede cambiar aunque la factura ya esté confirmada; suma al costo real de esa orden. {!nuevaOrden && <button type="button" className="underline font-medium text-z-ink" onClick={() => setNuevaOrden({ cliente: '', descripcion: '', valor: '' })}>+ Crear orden nueva</button>}</span>
                {nuevaOrden && <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_.8fr_auto_auto] gap-2 mt-2 items-end">
                  <div className="z-field"><label htmlFor="no-c">Cliente</label><input id="no-c" value={nuevaOrden.cliente} onChange={e => setNuevaOrden({ ...nuevaOrden, cliente: e.target.value })} /></div>
                  <div className="z-field"><label htmlFor="no-d">Trabajo</label><input id="no-d" placeholder="Cocina, placard…" value={nuevaOrden.descripcion} onChange={e => setNuevaOrden({ ...nuevaOrden, descripcion: e.target.value })} /></div>
                  <div className="z-field"><label htmlFor="no-v">Se cobra sin IVA</label><input id="no-v" type="number" min="0" value={nuevaOrden.valor} onChange={e => setNuevaOrden({ ...nuevaOrden, valor: e.target.value })} /></div>
                  <button type="button" className="btn btn-primary btn-sm mb-1" onClick={crearOrden}>Crear</button>
                  <button type="button" className="btn btn-quiet btn-sm mb-1" onClick={() => setNuevaOrden(null)}>Cancelar</button>
                </div>}</div>
            </div>

            <div>
              <div className="flex items-center mb-2"><h3 className="text-[14px] font-semibold flex-1">Renglones</h3>
                {sinInsumo > 0 && <Badge tone="warning">{sinInsumo} sin insumo</Badge>}</div>
              <div className="overflow-auto border rounded-lg" style={{ borderColor: 'var(--z-line)' }}>
                <table className="w-full text-[13px]">
                  <thead><tr><th>Código</th><th>Descripción</th><th className="text-right">Cant.</th><th className="text-right">Lista</th><th className="text-right">Dto.</th><th className="text-right">Neto unit.</th><th>Insumo del catálogo</th></tr></thead>
                  <tbody>{items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="tabular-nums">{it.codigo_proveedor || '—'}</td>
                      <td className="min-w-[180px]">{it.descripcion}</td>
                      <td className="text-right tabular-nums">{it.cantidad} {it.unidad}</td>
                      <td className="text-right tabular-nums">{$(it.precio_lista_unit)}</td>
                      <td className="text-right tabular-nums">{it.descuento_pct ? `${it.descuento_pct}%` : '—'}</td>
                      <td className="text-right"><input type="number" step="0.01" className="w-[110px] text-right" value={it.precio_neto_unit ?? ''} onChange={e => setItem(i, 'precio_neto_unit', e.target.value === '' ? null : Number(e.target.value))} disabled={f.estado !== 'pendiente'} aria-label="Neto unitario" /></td>
                      <td className="min-w-[220px]">
                        <div className="flex gap-1">
                          <select value={it.insumo_id || ''} onChange={e => setItem(i, 'insumo_id', e.target.value)} disabled={f.estado !== 'pendiente'} aria-label="Insumo">
                            <option value="">— Elegir —</option>
                            {insumos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                          </select>
                          {f.estado === 'pendiente' && <button className="btn btn-quiet btn-icon" title="Crear insumo nuevo" onClick={() => nuevoInsumo(i)} aria-label="Crear insumo"><Icon name="add" /></button>}
                        </div>
                      </td>
                    </tr>))}</tbody>
                </table>
              </div>
              <p className="text-[12px] text-z-ink-3 mt-2">Al confirmar, Zebrano recuerda qué insumo es cada código de este proveedor y la próxima factura lo asigna sola.</p>
            </div>
            <Imputaciones facturaId={id} items={items} />
            <div className="z-field"><label>Notas</label><textarea rows={2} value={f.notas || ''} onChange={e => setF({ ...f, notas: e.target.value })} /></div>
            {conflictos?.length > 0 && (
              <div className="rounded-lg px-4 py-3 text-[13px] grid gap-3" style={{ background: 'rgb(var(--z-warning-c) / 0.1)', border: '1px solid rgb(var(--z-warning-c) / 0.3)' }}>
                <div className="font-semibold text-z-ink">Estos insumos ya tienen precio de otro proveedor. ¿Cuál toma el cotizador?</div>
                {conflictos.map((c, i) => (
                  <div key={c.insumo_id} className="grid gap-1">
                    <div className="text-z-ink">{c.insumo}</div>
                    {[['nuevo', `${c.proveedor_nuevo || 'Este proveedor'}: ${$(c.precio_nuevo)} (esta factura)`], ['vigente', `${c.proveedor_vigente || 'Proveedor anterior'}: ${$(c.precio_vigente)} (${fecha(c.fecha_vigente)})`], ['ultimo', 'Siempre la última factura, sea del proveedor que sea']].map(([v, l]) => (
                      <label key={v} className="flex items-center gap-2 text-z-ink-2"><input type="radio" className="w-auto" checked={c.eleccion === v} onChange={() => setConflictos(xs => xs.map((x, j) => j === i ? { ...x, eleccion: v } : x))} />{l}</label>
                    ))}
                  </div>
                ))}
                <div className="text-[12px] text-z-ink-3">Si es otro producto (otro color o medida), cancelá y elegí otro insumo en el renglón. Después tocá "Confirmar factura" otra vez.</div>
              </div>
            )}
            {error && <div role="alert" className="text-[13px]" style={{ color: 'rgb(var(--z-danger-c))' }}>{error}</div>}
          </div>
          <div className="z-drawer-foot">
            {f.estado === 'pendiente' ? <>
              <button className="btn btn-quiet mr-auto" onClick={descartar} disabled={saving}>Descartar</button>
              <button className="btn btn-secondary" onClick={() => guardar(false)} disabled={saving}>Guardar</button>
              <button className="btn btn-primary" onClick={() => guardar(true)} disabled={saving}><Icon name="task_alt" />Confirmar factura</button>
            </> : <>
              <Badge tone={f.estado === 'confirmada' ? 'success' : 'neutral'}>{f.estado}</Badge>
              <button className="btn btn-secondary" onClick={() => guardar(false)} disabled={saving}>Guardar proyecto y notas</button>
            </>}
          </div>
        </>}
      </div>
    </div>
  );
}

const Dato = ({ l, v }) => <div><div className="text-[12px] text-z-ink-3 mb-1">{l}</div><div className="tabular-nums">{v || '—'}</div></div>;

function Resumen() {
  const [rows, setRows] = useState(null);
  useEffect(() => { supabase.from('compras_resumen_mensual').select('*').order('mes', { ascending: false }).then(({ data }) => setRows(data || [])); }, []);
  if (!rows) return <Spinner />;
  const meses = [...new Set(rows.map(r => r.mes))];
  const suma = (rs, k) => rs.reduce((a, r) => a + Number(r[k] || 0), 0);
  const cols = [['neto', 'Neto'], ['iva_21', 'IVA 21%'], ['iva_105', 'IVA 10,5%'], ['percepciones', 'Percepciones'], ['otros_impuestos', 'Otros imp.'], ['total', 'Total']];
  return (
    <div className="grid gap-3">
      <div className="card overflow-auto">
        <table className="w-full text-[13px]">
          <thead><tr><th>Mes</th><th className="text-right">Facturas</th>{cols.map(([k, l]) => <th key={k} className="text-right">{l}</th>)}<th className="text-right">Neto USD</th><th className="text-right">A nombre del cliente</th></tr></thead>
          <tbody>{meses.length === 0 ? <tr><td colSpan={10}><EmptyState icon="calculate" title="Sin facturas todavía" /></td></tr> : meses.map(m => {
            const rs = rows.filter(r => r.mes === m);
            return <tr key={m}><td className="font-medium text-z-ink">{m}</td><td className="text-right tabular-nums">{suma(rs, 'facturas')}</td>
              {cols.map(([k]) => <td key={k} className={`text-right tabular-nums${k === 'total' ? ' font-semibold text-z-ink' : ''}`}>{$(suma(rs, k))}</td>)}
              <td className="text-right tabular-nums">{usd(suma(rs, 'neto_usd'))}</td>
              <td className="text-right tabular-nums">{$(suma(rs.filter(r => r.a_nombre_de === 'cliente'), 'total'))}</td></tr>;
          })}</tbody>
          {meses.length > 0 && <tfoot><tr className="font-semibold"><td>Total</td><td className="text-right tabular-nums">{suma(rows, 'facturas')}</td>{cols.map(([k]) => <td key={k} className="text-right tabular-nums">{$(suma(rows, k))}</td>)}<td className="text-right tabular-nums">{usd(suma(rows, 'neto_usd'))}</td><td className="text-right tabular-nums">{$(suma(rows.filter(r => r.a_nombre_de === 'cliente'), 'total'))}</td></tr></tfoot>}
        </table>
      </div>
      <p className="text-[12px] text-z-ink-3 m-0">Incluye facturas pendientes y confirmadas (no las descartadas). El IVA es crédito fiscal y las percepciones son pago a cuenta: se recuperan, pero salen de caja el día de la compra. Base para el cálculo financiero.</p>
    </div>
  );
}

function CostoOrdenes() {
  const [rows, setRows] = useState(null);
  useEffect(() => { supabase.from('proyecto_costos').select('*').order('estado').then(({ data }) => setRows(data || [])); }, []);
  if (!rows) return <Spinner />;
  return (
    <div className="grid gap-3">
      <div className="card overflow-auto">
        <table className="w-full text-[13px]">
          <thead><tr><th>Orden / proyecto</th><th>Estado</th><th className="text-right">Se cobra (sin IVA)</th><th className="text-right">Material (facturas)</th><th className="text-right">Otros gastos</th><th className="text-right">Horas</th><th className="text-right">Mano de obra</th><th className="text-right">Estructura</th><th className="text-right">Costo real</th><th className="text-right">Margen</th></tr></thead>
          <tbody>{rows.length === 0 ? <tr><td colSpan={10}><EmptyState icon="assignment" title="Sin órdenes todavía">Cuando haya proyectos, vinculá cada factura a su orden y cargá las horas: acá ves el costo real contra lo que se cobra.</EmptyState></td></tr> : rows.map(r => (
            <tr key={r.proyecto_id}>
              <td className="font-medium text-z-ink">{r.ots || 'Sin OT'} · {r.cliente || r.nombre}<div className="text-[11.5px] text-z-ink-3 font-normal">{r.facturas} factura(s){Number(r.material_a_nombre_cliente) ? ` · ${$(r.material_a_nombre_cliente)} a nombre del cliente` : ''}</div></td>
              <td><Badge value={r.estado} /></td>
              <td className="text-right tabular-nums">{$(r.facturacion_sin_iva)}</td>
              <td className="text-right tabular-nums">{$(r.material_real)}</td>
              <td className="text-right tabular-nums">{$(r.otros_gastos_real)}</td>
              <td className="text-right tabular-nums">{Number(r.horas_reales).toLocaleString('es-AR')}</td>
              <td className="text-right tabular-nums">{$(r.mo_real)}</td>
              <td className="text-right tabular-nums">{$(r.estructura_real)}</td>
              <td className="text-right tabular-nums font-medium">{$(r.costo_real)}</td>
              <td className="text-right tabular-nums" style={{ color: r.margen < 0 ? 'rgb(var(--z-danger-c))' : undefined }}>{r.margen != null ? `${$(r.margen)} · ${r.margen_pct ?? '—'}%` : '—'}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="text-[12px] text-z-ink-3 m-0">Costo real = renglones de facturas confirmadas imputados a la orden (o la factura entera si se vinculó sin repartir) + gastos de caja chica y finanzas cargados a la orden + horas cargadas × costo hora (mano de obra y gastos fijos de Personal y estructura).</p>
    </div>
  );
}

// Reparte los renglones de la factura entre órdenes de trabajo. Lo no imputado queda como stock.
function Imputaciones({ facturaId, items }) {
  const [ots, setOts] = useState([]);
  const [imps, setImps] = useState([]);
  const [otTodo, setOtTodo] = useState('');
  const [nueva, setNueva] = useState({}); // itemId -> {ot, cant}
  const [error, setError] = useState('');
  const cargar = useCallback(async () => {
    const ids = items.map(i => i.id);
    const [{ data: o }, { data: im }] = await Promise.all([
      supabase.from('ordenes_trabajo').select('id, numero_ot, estado, proyectos(nombre, clientes(nombre))').neq('estado', 'cancelada').order('numero_ot', { ascending: false }),
      ids.length ? supabase.from('compra_imputaciones').select('id, item_id, ot_id, cantidad').in('item_id', ids) : Promise.resolve({ data: [] }),
    ]);
    setOts(o || []); setImps(im || []);
  }, [items]);
  useEffect(() => { cargar(); }, [cargar]);
  const nombreOt = o => `${o.numero_ot} · ${o.proyectos?.clientes?.nombre || o.proyectos?.nombre || ''}`;
  const run = async q => { setError(''); const { error } = await q; if (error) setError(error.message); await cargar(); };
  const todo = () => otTodo && run(supabase.rpc('imputar_factura_completa', { p_factura: facturaId, p_ot: otTodo }));
  const agregar = it => { const n = nueva[it.id] || {}; if (!n.ot || !Number(n.cant)) return; setNueva(x => ({ ...x, [it.id]: {} })); run(supabase.from('compra_imputaciones').upsert({ item_id: it.id, ot_id: n.ot, cantidad: Number(n.cant) }, { onConflict: 'item_id,ot_id' })); };
  if (!items.length) return null;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="text-[14px] font-semibold flex-1">Imputación a órdenes de trabajo</h3>
        <select value={otTodo} onChange={e => setOtTodo(e.target.value)} aria-label="Orden para toda la factura">
          <option value="">Toda la factura a…</option>
          {ots.map(o => <option key={o.id} value={o.id}>{nombreOt(o)}</option>)}
        </select>
        <button type="button" className="btn btn-secondary btn-sm" onClick={todo} disabled={!otTodo}>Imputar completa</button>
      </div>
      <div className="overflow-auto border rounded-lg" style={{ borderColor: 'var(--z-line)' }}>
        <table className="w-full text-[13px]">
          <thead><tr><th>Renglón</th><th className="text-right">Cant.</th><th>Imputado a</th><th className="text-right">Stock</th><th>Agregar</th></tr></thead>
          <tbody>{items.map(it => {
            const mias = imps.filter(m => m.item_id === it.id);
            const resto = Number(it.cantidad) - mias.reduce((s, m) => s + Number(m.cantidad), 0);
            const n = nueva[it.id] || {};
            return (
              <tr key={it.id}>
                <td className="min-w-[180px]">{it.descripcion}</td>
                <td className="text-right tabular-nums">{it.cantidad} {it.unidad}</td>
                <td>{mias.length === 0 ? <span className="text-z-ink-3">—</span> : mias.map(m => { const o = ots.find(x => x.id === m.ot_id); return (
                  <div key={m.id} className="flex items-center gap-1 whitespace-nowrap">{m.cantidad} → {o ? nombreOt(o) : 'OT'}
                    <button type="button" className="btn btn-quiet btn-icon" aria-label="Quitar imputación" onClick={() => run(supabase.from('compra_imputaciones').delete().eq('id', m.id))}><Icon name="close" size={14} /></button></div>); })}</td>
                <td className="text-right tabular-nums">{resto}</td>
                <td><div className="flex gap-1 items-center">
                  <select value={n.ot || ''} onChange={e => setNueva(x => ({ ...x, [it.id]: { ...n, ot: e.target.value, cant: n.cant ?? resto } }))} aria-label="Orden">
                    <option value="">OT…</option>{ots.map(o => <option key={o.id} value={o.id}>{nombreOt(o)}</option>)}
                  </select>
                  <input type="number" min="0" step="any" className="w-[70px] text-right" value={n.cant ?? ''} onChange={e => setNueva(x => ({ ...x, [it.id]: { ...n, cant: e.target.value } }))} aria-label="Cantidad" />
                  <button type="button" className="btn btn-quiet btn-icon" aria-label="Imputar" onClick={() => agregar(it)}><Icon name="add" /></button>
                </div></td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {error && <div role="alert" className="text-[13px] mt-2" style={{ color: 'rgb(var(--z-danger-c))' }}>{error}</div>}
      <p className="text-[12px] text-z-ink-3 mt-2">Ejemplo: 20 placas → 4 a una OT y 16 a otra. Lo que no se imputa queda como stock. Solo cuentan en la rentabilidad las facturas confirmadas.</p>
    </div>
  );
}
