// respaldo-datos (30/12/2026) — copia horaria de las tablas del ERP al bucket privado `respaldos` (JSON comprimido).
// Complementa el backup diario de Supabase: baja la pérdida máxima de 24 h a 1 h ante un borrado o una migración mala.
// Vive en el mismo proyecto: no cubre la pérdida del proyecto entero ni los archivos de Storage.
// La llama pg_cron con x-kb-secret. Restaurar: docs/restaurar-respaldo.md
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE);
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const HORARIAS = 48, DIARIAS = 30;

async function interno(req: Request): Promise<boolean> {
  if ((req.headers.get("Authorization") ?? "") === `Bearer ${SERVICE}`) return true;
  const llave = req.headers.get("x-kb-secret");
  if (!llave) return false;
  const { data } = await sb.rpc("kb_sync_secret");
  return !!data && llave === data;
}
const pasar = (b: Blob, t: CompressionStream | DecompressionStream) => new Response(b.stream().pipeThrough(t));
const contar = (d: Record<string, unknown[]>) => Object.values(d).reduce((n, f) => n + f.length, 0);

async function podar(b: ReturnType<typeof sb.storage.from>, carpeta: string, quedan: number) {
  const { data, error } = await b.list(carpeta, { limit: 1000, sortBy: { column: "name", order: "desc" } });
  if (error) throw error;
  const viejos = data.slice(quedan).map((f) => `${carpeta}/${f.name}`);
  if (viejos.length) { const { error: e } = await b.remove(viejos); if (e) throw e; }
}

Deno.serve(async (req) => {
  if (!(await interno(req))) return json({ ok: false, error: "no autorizado" }, 401);
  try {
    const { data, error } = await sb.rpc("respaldo_exportar");
    if (error) throw error;
    const filas = contar(data);
    if (!filas) throw new Error("la exportación vino vacía");
    const gz = await pasar(new Blob([JSON.stringify(data)]), new CompressionStream("gzip")).blob();
    const b = sb.storage.from("respaldos"), hora = new Date().toISOString().slice(0, 13).replace("T", "_");
    const rutas = [`horario/${hora}.json.gz`, `diario/${hora.slice(0, 10)}.json.gz`]; // el diario queda con la última hora del día
    for (const r of rutas) {
      const { error: e } = await b.upload(r, gz, { contentType: "application/gzip", upsert: true });
      if (e) throw e;
    }
    // Se relee lo guardado: un respaldo que no se puede abrir no cuenta.
    const { data: leido, error: e2 } = await b.download(rutas[0]);
    if (e2) throw e2;
    const releidas = contar(await pasar(leido, new DecompressionStream("gzip")).json());
    if (releidas !== filas) throw new Error(`se guardaron ${releidas} filas de ${filas}`);
    await podar(b, "horario", HORARIAS);
    await podar(b, "diario", DIARIAS);
    return json({ ok: true, archivo: rutas[0], tablas: Object.keys(data).length, filas, kb: Math.round(gz.size / 1024) });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message ?? String(e) }, 500);
  }
});
