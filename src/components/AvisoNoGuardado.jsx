import { useEffect, useState } from 'react';

// Escucha las escrituras que fallan (src/lib/supabase.js). Queda hasta cerrarlo: un dato perdido no puede pasar de largo.
export default function AvisoNoGuardado() {
  const [motivo, setMotivo] = useState(null);
  useEffect(() => {
    const f = e => setMotivo(e.detail);
    window.addEventListener('z-no-guardado', f);
    return () => window.removeEventListener('z-no-guardado', f);
  }, []);
  if (!motivo) return null;
  return (
    <div role="alert" className="card flex items-center gap-3 p-4" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 9999, width: 'min(520px, calc(100vw - 32px))', borderColor: 'var(--z-error)' }}>
      <span className="flex-1"><strong>El último cambio no se guardó.</strong> Motivo: {motivo}. Revisalo y volvé a intentar.</span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMotivo(null)}>Entendido</button>
    </div>
  );
}
