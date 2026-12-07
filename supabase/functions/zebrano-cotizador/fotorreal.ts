// @ts-nocheck
// v86 (07/12/2026): render fotorrealista de UNA pared a partir del dibujo exacto ya aprobado (foto + mueble dibujado).
// La IA solo retoca: intensidad baja para que respete puertas, cajones y medidas. La app muestra el resultado recortado
// a la silueta del mueble sobre la foto original, así el fondo queda idéntico a la foto.
// Proveedores en orden (FOTORREAL_ORDEN): cloudflare (gratis, 10.000 neurons/día), gemini (sin cupo gratis de imagen:
// funciona solo con facturación activa), kontext (Pollinations, pago por imagen).
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import { svgSobreFoto, tamImagen } from "./dibujo.ts";

const CF_ID = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? "", CF_TK = Deno.env.get("CLOUDFLARE_API_TOKEN") ?? "";
const GK = Deno.env.get("GEMINI_API_KEY") ?? "", PK = Deno.env.get("POLLINATIONS_API_KEY") ?? "";

const PROMPT = (estilo) => `Photorealistic interior photo. The flat drawn cabinets on the wall are new custom furniture: render ONLY them as real ${estilo || "matte white melamine"} cabinets with natural light, soft contact shadows and slim metal handles. Keep EXACTLY every door, drawer, gap line, open niche, size and position of the drawing. Do not add, remove or move anything. Everything else in the photo stays exactly the same: same walls, tiles, objects, camera and framing.`;
const NEG = "extra doors, extra drawers, extra cabinets, oven, hood, distorted, warped lines, blurry, cartoon, drawing, text, watermark";

const b64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function cloudflare(png64, w, h, estilo) {
  if (!CF_ID || !CF_TK) throw new Error("CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN no configurados");
  // SD 1.5 está entrenado en 512 px: a más resolución deforma
  const k = Math.min(1, 768 / Math.max(w, h)), W = Math.round(w * k / 8) * 8, H = Math.round(h * k / 8) * 8;
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ID}/ai/run/@cf/runwayml/stable-diffusion-v1-5-img2img`, {
    method: "POST", headers: { Authorization: `Bearer ${CF_TK}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: PROMPT(estilo), negative_prompt: NEG, image_b64: png64, strength: Number(Deno.env.get("FOTORREAL_INTENSIDAD") || 0.35), num_steps: 20, guidance: 7.5, width: W, height: H }),
    signal: AbortSignal.timeout(120000),
  });
  const ct = r.headers.get("content-type") || "";
  if (!r.ok || !ct.startsWith("image/")) throw new Error(`HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), ct };
}

async function gemini(png64, estilo) {
  if (!GK) throw new Error("GEMINI_API_KEY no configurada");
  const errs = [];
  for (const m of (Deno.env.get("FOTORREAL_GEMINI_MODELS") || "gemini-2.5-flash-image,gemini-3.1-flash-image-preview").split(",").map((x) => x.trim()).filter(Boolean)) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GK}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: "image/png", data: png64 } }, { text: PROMPT(estilo) }] }], generationConfig: { responseModalities: ["IMAGE"] } }),
      signal: AbortSignal.timeout(120000),
    });
    const d = await r.json().catch(() => ({}));
    const part = (d.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
    if (part) return { bytes: deB64(part.inlineData.data), ct: part.inlineData.mimeType || "image/png" };
    errs.push(`${m}: ${(d.error?.message ?? "sin imagen").slice(0, 120)}`);
  }
  throw new Error(errs.join(" / "));
}

async function kontext(baseUrl, estilo) {
  if (!PK) throw new Error("POLLINATIONS_API_KEY no configurada");
  const r = await fetch(`https://gen.pollinations.ai/image/${encodeURIComponent(PROMPT(estilo))}?model=kontext&image=${encodeURIComponent(baseUrl)}&nologo=true&seed=7`, { headers: { Authorization: `Bearer ${PK}` }, signal: AbortSignal.timeout(120000) });
  if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/")) throw new Error(`HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 160)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), ct: r.headers.get("content-type") };
}

let resvgListo = null;
// url: foto de la pared; pts: sus 4 esquinas; mods: módulos de esa pared. Devuelve { base, render, modelo, avisos }.
export async function fotorrealista({ sb, url, pts, mods, estilo, subir }) {
  resvgListo ??= initWasm(fetch("https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  await resvgListo;
  const r = await fetch(url); if (!r.ok) throw new Error(`Foto: HTTP ${r.status}`);
  const b = new Uint8Array(await r.arrayBuffer()), t = tamImagen(b); if (!t) throw new Error("Foto: formato no reconocido");
  const ct = r.headers.get("content-type")?.startsWith("image/png") ? "image/png" : "image/jpeg";
  const png = new Resvg(svgSobreFoto(`data:${ct};base64,${b64(b)}`, t[0], t[1], pts, mods), { fitTo: { mode: "width", value: Math.min(t[0], 1280) } }).render().asPng();
  const base = await subir(sb, png, "image/png"), png64 = b64(png), errores = [];
  const prov = { cloudflare: () => cloudflare(png64, t[0], t[1], estilo), gemini: () => gemini(png64, estilo), kontext: () => kontext(base, estilo) };
  for (const n of (Deno.env.get("FOTORREAL_ORDEN") || "cloudflare,gemini,kontext").split(",").map((x) => x.trim()).filter((x) => prov[x])) {
    try { const out = await prov[n](); return { base, render: await subir(sb, out.bytes, out.ct), modelo: n, avisos: errores.join(" | ") || null }; }
    catch (e) { errores.push(`${n}: ${e.message}`); }
  }
  return { base, render: null, modelo: null, avisos: errores.join(" | ") };
}
