// @ts-nocheck
// v86 (07/12/2026): render fotorrealista de UNA pared a partir del dibujo exacto ya aprobado (foto + mueble dibujado).
// La IA solo retoca: intensidad baja para que respete puertas, cajones y medidas. La app muestra el resultado recortado
// a la silueta del mueble sobre la foto original, así el fondo queda idéntico a la foto.
// Proveedores en orden (FOTORREAL_ORDEN): cloudflare FLUX.2 klein (gratis, 10.000 neurons/día; v86.2: SD 1.5 img2img ya no se habilita a cuentas nuevas), gemini (sin cupo gratis de imagen:
// funciona solo con facturación activa), kontext (Pollinations, pago por imagen).
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";
import { svgSobreFoto, tamImagen, contornos, layoutPared } from "./dibujo.ts";

const CF_ID = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? "", CF_TK = Deno.env.get("CLOUDFLARE_API_TOKEN") ?? "";
const GK = Deno.env.get("GEMINI_API_KEY") ?? "", PK = Deno.env.get("POLLINATIONS_API_KEY") ?? "";

const PROMPT = (estilo) => `Photorealistic interior photo. The flat drawn cabinets on the wall are new custom furniture: render ONLY them as real ${estilo || "matte white melamine"} cabinets with natural light, soft contact shadows and slim metal handles. Keep EXACTLY every door, drawer, gap line, open niche, size and position of the drawing. Do not add, remove or move anything. Everything else in the photo stays exactly the same: same walls, tiles, objects, camera and framing.`;

const b64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
// v87.1: el formato real sale de los bytes (FLUX devuelve JPEG en base64; con la etiqueta PNG resvg no lo dibuja).
const tipo = (b) => (b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b[0] === 0x89 ? "image/png" : b[8] === 0x57 && b[9] === 0x45 ? "image/webp" : "image/png");

// FLUX.2 klein (Cloudflare): edición con imagen de referencia por multipart; la referencia tiene que ser menor a 512x512.
async function cloudflare(chico, w, h, estilo, extra = [], prompt = null, modelos = null) {
  if (!CF_ID || !CF_TK) throw new Error("CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN no configurados");
  const k = 1280 / Math.max(w, h), W = Math.round(w * k / 16) * 16, H = Math.max(256, Math.round(h * k / 16) * 16);
  const errs = [];
  for (const m of (modelos || Deno.env.get("FOTORREAL_CF_MODELS") || "@cf/black-forest-labs/flux-2-klein-4b,@cf/black-forest-labs/flux-2-klein-9b").split(",").map((x) => x.trim()).filter(Boolean)) {
    const fd = new FormData();
    fd.append("prompt", prompt ?? `Using image 0: ${PROMPT(estilo)}`);
    fd.append("input_image_0", new Blob([chico], { type: "image/png" }), "base.png");
    extra.forEach((x, i) => fd.append(`input_image_${i + 1}`, new Blob([x], { type: "image/png" }), `ref${i + 1}.png`));
    fd.append("width", String(W)); fd.append("height", String(H)); fd.append("seed", String(prompt ? Math.floor(Math.random() * 1e6) : 7)); // v90.4: sin marcar, cada "Rehacer" da otra versión
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ID}/ai/run/${m}`, { method: "POST", headers: { Authorization: `Bearer ${CF_TK}` }, body: fd, signal: AbortSignal.timeout(120000) });
    const ct = r.headers.get("content-type") || "";
    if (r.ok && ct.startsWith("image/")) return { bytes: new Uint8Array(await r.arrayBuffer()), ct };
    const d = await r.json().catch(() => ({}));
    const img = d?.result?.image;
    if (r.ok && img) return { bytes: deB64(img), ct: "image/png" };
    errs.push(`${m.split("/").pop()}: HTTP ${r.status} ${JSON.stringify(d?.errors ?? d).slice(0, 160)}`);
  }
  throw new Error(errs.join(" / "));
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
  const svg = svgSobreFoto(`data:${ct};base64,${b64(b)}`, t[0], t[1], pts, mods);
  const png = new Resvg(svg, { fitTo: { mode: "width", value: Math.min(t[0], 1280) } }).render().asPng();
  const chico = new Resvg(svg, { fitTo: t[0] >= t[1] ? { mode: "width", value: 504 } : { mode: "height", value: 504 } }).render().asPng(); // referencia para FLUX (< 512 px)
  const base = await subir(sb, png, "image/png"), png64 = b64(png), errores = [];
  const prov = { cloudflare: () => cloudflare(chico, t[0], t[1], estilo), gemini: () => gemini(png64, estilo), kontext: () => kontext(base, estilo) };
  for (const n of (Deno.env.get("FOTORREAL_ORDEN") || "cloudflare,gemini,kontext").split(",").map((x) => x.trim()).filter((x) => prov[x])) {
    try {
      const out = await prov[n](); out.ct = tipo(out.bytes);
      const ia = await subir(sb, out.bytes, out.ct);
      // v87: la composición final se hace acá (foto original + render recortado a la silueta del mueble), así la app y el PDF muestran una sola imagen.
      const clip = contornos(pts, mods).map((p) => `<polygon points="${p}"/>`).join("");
      const comp = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${t[0]}" height="${t[1]}" viewBox="0 0 ${t[0]} ${t[1]}"><defs><clipPath id="m">${clip}</clipPath></defs><image href="data:${ct};base64,${b64(b)}" width="${t[0]}" height="${t[1]}" preserveAspectRatio="none"/><image href="data:${out.ct};base64,${b64(out.bytes)}" width="${t[0]}" height="${t[1]}" preserveAspectRatio="none" clip-path="url(#m)"/></svg>`;
      let render = ia;
      try { render = await subir(sb, new Resvg(comp, { fitTo: { mode: "width", value: Math.min(t[0], 1280) } }).render().asPng(), "image/png"); }
      catch (e) { errores.push(`composición: ${e.message}`); }
      return { base, render, ia, modelo: n, avisos: errores.join(" | ") || null };
    }
    catch (e) { errores.push(`${n}: ${e.message}`); }
  }
  return { base, render: null, modelo: null, avisos: errores.join(" | ") };
}

// v90 (08/12/2026): sin marcar nada en la foto. FLUX.2 klein recibe la foto del lugar (imagen 0) y el plano de frente exacto de
// esa pared (imagen 1, del mismo layout que el plano técnico) y coloca los muebles. Sin composición: devuelve la foto editada.
const BLANCO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";
export function elevacion(mods) {
  const { W, H } = layoutPared(mods), m = 120, iw = W + 2 * m, ih = H + 2 * m; // 1 px = 1 mm
  const pts = [[m, ih - m], [iw - m, ih - m], [iw - m, m], [m, m]];
  const svg = svgSobreFoto(BLANCO, iw, ih, pts, mods).replace("</svg>", `<line x1="0" y1="${ih - m}" x2="${iw}" y2="${ih - m}" stroke="#555" stroke-width="6"/></svg>`); // línea de piso
  return { svg, iw, ih };
}
export async function fotorrealSinMarcar({ sb, url, mods, estilo, subir }) {
  resvgListo ??= initWasm(fetch("https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  await resvgListo;
  const r = await fetch(url); if (!r.ok) throw new Error(`Foto: HTTP ${r.status}`);
  const b = new Uint8Array(await r.arrayBuffer()), t = tamImagen(b); if (!t) throw new Error("Foto: formato no reconocido");
  const ct = tipo(b), lado = (w, h) => (w >= h ? { mode: "width", value: 504 } : { mode: "height", value: 504 });
  const foto = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${t[0]}" height="${t[1]}"><image href="data:${ct};base64,${b64(b)}" width="${t[0]}" height="${t[1]}"/></svg>`, { fitTo: lado(t[0], t[1]) }).render().asPng();
  const e = elevacion(mods), plano = new Resvg(e.svg, { fitTo: lado(e.iw, e.ih) }).render().asPng();
  const lista = layoutPared(mods).cajas.map((c) => `${c.m.nombre} (${c.w} mm wide, ${c.h} mm tall${c.m.ubicacion ? `, ${c.m.ubicacion}` : ""})`).join("; ");
  const prompt = `Image 0 is a photo of a room. Image 1 is the exact front-view drawing of new custom cabinets for one wall of that room (the dark line is the floor). Edit image 0: install exactly the cabinets of image 1 flat against the wall where they belong according to their location below (if no location, the main wall facing the camera), at real scale and in correct perspective, as real ${estilo || "matte white melamine"} cabinets with slim metal handles, natural light and soft shadows. Cabinets: ${lista}. Keep EXACTLY the number and layout of doors, drawers and open niches of image 1; wall cabinets go up to the same height as the tall cabinet. There are EXACTLY ${layoutPared(mods).cajas.length} new cabinet(s) in total: do not add any other cabinet, shelf or furniture anywhere, and do not change existing furniture or appliances.${layoutPared(mods).cajas.some((c) => /heladera/i.test(c.m.nombre ?? "")) ? " The empty space below the cabinet over the refrigerator is the refrigerator space: put a refrigerator there." : ""} Keep the rest of the photo identical: same camera, framing, walls, tiles, floor, door, window and objects.`;
  const base = await subir(sb, plano, "image/png");
  const out = await cloudflare(foto, t[0], t[1], estilo, [plano], prompt, Deno.env.get("FOTORREAL_SM_MODELS") || "@cf/black-forest-labs/flux-2-klein-9b,@cf/black-forest-labs/flux-2-klein-4b");
  out.ct = tipo(out.bytes);
  return { base, render: await subir(sb, out.bytes, out.ct), modelo: "cloudflare-flux2-sin-marcar", avisos: null };
}
