// respaldo-datos (30/12/2026) — copia horaria de las tablas del ERP al bucket privado `respaldos` (JSON comprimido).
// Complementa el backup diario de Supabase: baja la pérdida máxima de 24 h a 1 h ante un borrado o una migración mala.
// Con { externo: true } (una vez por día) copia datos y archivos a la rama `respaldo` del repo privado `zebrano` en GitHub:
// cubre la pérdida del proyecto y los archivos de Storage. Nunca borra nada de esa rama. Las claves internas no salen.
// La llama pg_cron con x-kb-secret. Restaurar: docs/restaurar-respaldo.md
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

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

const GH = "https://api.github.com/repos/martin-tomasella/zebrano", RAMA = "respaldo", LOTE_MB = 25;
async function gh(ruta: string, body?: unknown, metodo = body ? "POST" : "GET") {
  const r = await fetch(GH + ruta, {
    method: metodo, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${Deno.env.get("GITHUB_TOKEN")}`, "User-Agent": "zebrano-erp", Accept: "application/vnd.github+json" },
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`GitHub ${metodo} ${ruta.split("?")[0]}: ${r.status} ${d.message ?? ""}`);
  return d;
}

const CLAVE = /sk-ant-|sk-proj-|sk-[A-Za-z0-9]{20}|ghp_|github_pat_|GOCSPX-|AIza[\w-]{20}|eyJ[\w-]{20,}\.|ya29\.|APP_USR-|xox[bp]-|"[a-z_]*(secret|password|api_?key|token)[a-z_]*":"[^"]{12,}"/i;
async function datosSinClaves(): Promise<Uint8Array> {
  const { data, error } = await sb.rpc("respaldo_exportar");
  if (error) throw error;
  data.zebrano_contexto = data.zebrano_contexto.filter((f: { clave: string }) => !/key|secret|token|n8n/i.test(f.clave));
  for (const [tabla, filas] of Object.entries(data)) {
    if (CLAVE.test(JSON.stringify(filas))) throw new Error(`hay algo con forma de clave en ${tabla}: no se copia nada`);
  }
  return new Uint8Array(await pasar(new Blob([JSON.stringify(data)]), new CompressionStream("gzip")).arrayBuffer());
}

async function externo() {
  if ((await gh("")).private !== true) throw new Error("el repo de respaldo no es privado: no se copia nada");
  const base = (await gh(`/git/ref/heads/${RAMA}`)).object.sha;
  const arbol = await gh(`/git/trees/${base}?recursive=1`);
  if (arbol.truncated) throw new Error("el árbol del repo es demasiado grande para compararlo");
  const ya = new Map<string, number>(arbol.tree.map((t: { path: string; size?: number }) => [t.path, t.size ?? 0]));
  const tree: unknown[] = [];
  const sumar = async (path: string, u: Uint8Array) => {
    const { sha } = await gh("/git/blobs", { content: encodeBase64(u), encoding: "base64" });
    tree.push({ path, mode: "100644", type: "blob", sha });
  };
  await sumar(`datos/${new Date().toISOString().slice(0, 10)}.json.gz`, await datosSinClaves());

  const { data: objetos, error } = await sb.rpc("respaldo_objetos");
  if (error) throw error;
  // `reciente`: se vuelve a subir por si lo reemplazó otro del mismo tamaño.
  const faltan = (objetos as { bucket: string; ruta: string; bytes: number; reciente: boolean }[])
    .filter((o) => ya.get(`archivos/${o.bucket}/${o.ruta}`) !== o.bytes || o.reciente);
  let bytes = 0, i = 0;
  for (; i < faltan.length && (i === 0 || bytes + faltan[i].bytes <= LOTE_MB * 1048576); i++) {
    const { bucket, ruta, bytes: n } = faltan[i];
    const { data: b, error: e } = await sb.storage.from(bucket).download(ruta);
    if (e) throw new Error(`${ruta}: ${e.message}`);
    const u = new Uint8Array(await b.arrayBuffer());
    if (u.length !== n) throw new Error(`${ruta}: bajó incompleto`);
    await sumar(`archivos/${bucket}/${ruta}`, u);
    bytes += n;
  }
  const t = await gh("/git/trees", { base_tree: base, tree });
  const c = await gh("/git/commits", { message: `Respaldo ${new Date().toISOString().slice(0, 16)}Z`, tree: t.sha, parents: [base] });
  await gh(`/git/refs/heads/${RAMA}`, { sha: c.sha }, "PATCH");
  const estado = { at: new Date().toISOString(), archivos: i, pendientes: faltan.length - i, total: objetos.length };
  const { error: e3 } = await sb.from("zebrano_contexto").upsert({ clave: "respaldo_externo", valor: estado, updated_at: estado.at }, { onConflict: "clave" });
  if (e3) throw e3;
  return { ok: true, ...estado, mb: Math.round(bytes / 104857.6) / 10 };
}

Deno.serve(async (req) => {
  if (!(await interno(req))) return json({ ok: false, error: "no autorizado" }, 401);
  try {
    const pedido = await req.json().catch(() => ({}));
    if (pedido?.externo) return json(await externo());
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
