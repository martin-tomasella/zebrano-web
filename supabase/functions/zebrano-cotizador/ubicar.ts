// @ts-nocheck
// v88 (08/12/2026): ubicación automática del mueble en la foto de cada pared. Gemini (cupo gratis de texto/visión) devuelve
// la caja (box_2d, 0-1000) donde va el mueble, del piso hacia arriba; de ahí salen las 4 esquinas del dibujo exacto.
// Sin Gemini o si falla, la app usa su posición de respaldo y el usuario la corrige con un toque.
import { layoutPared, tamImagen } from "./dibujo.ts";

const GK = Deno.env.get("GEMINI_API_KEY") ?? "";
const b64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };

function pedido(mods) {
  const { cajas, W, H } = layoutPared(mods);
  const lista = cajas.map((c) => `- ${c.m.nombre}: ${c.w} mm wide x ${c.h} mm tall, from ${c.y} mm to ${c.y + c.h} mm above the floor, ${c.x} mm from the left end. Location: ${c.m.ubicacion || "-"}`).join("\n");
  return `This photo shows one wall of a room where new custom cabinets will be installed. The cabinets for this wall, as one straight run:
${lista}
The whole run is ${W} mm wide and goes from the floor up to ${H} mm.
Find on this photo the exact rectangle of wall that the whole run will occupy, at real scale. Use visible references for scale: a standard door is about 2050 mm tall and 800 mm wide, a kitchen counter top is about 900 mm above the floor, floor-to-ceiling is about 2500-2700 mm. The bottom edge of the box is the floor line at that wall (even if hidden behind counters or appliances). Respect the location description (left/right of doors, corners, windows). Answer only JSON: {"box_2d":[ymin,xmin,ymax,xmax]} with values normalized 0-1000.`;
}

export async function ubicar(url, mods) {
  if (!GK) throw new Error("GEMINI_API_KEY no configurada");
  const r = await fetch(url); if (!r.ok) throw new Error(`Foto: HTTP ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer()), t = tamImagen(bytes); if (!t) throw new Error("Foto: formato no reconocido");
  const img = b64(bytes), mime = r.headers.get("content-type")?.startsWith("image/png") ? "image/png" : "image/jpeg";
  const errs = [];
  for (const m of (Deno.env.get("UBICAR_GEMINI_MODELS") || "gemini-3.5-flash,gemini-2.5-flash,gemini-3.5-flash-lite").split(",").map((x) => x.trim()).filter(Boolean)) {
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GK}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: mime, data: img } }, { text: pedido(mods) }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 } }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        try {
          const tx = d.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
          const j = JSON.parse(tx.slice(tx.indexOf("{"), tx.lastIndexOf("}") + 1)), b = j.box_2d;
          if (Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1]) return { puntos: esquinas(b.map((v) => Math.max(0, Math.min(1000, v))), t[0], t[1]), modelo: m };
          errs.push(`${m}: caja inválida`); break;
        } catch { errs.push(`${m}: sin JSON`); break; }
      }
      errs.push(`${m}: HTTP ${res.status}`);
      if (![429, 500, 503].includes(res.status)) break;
      if (i === 0) await new Promise((z) => setTimeout(z, 3000));
    }
  }
  throw new Error(errs.join(" / "));
}

// Caja normalizada -> 4 esquinas en píxeles [abajo-izq, abajo-der, arriba-der, arriba-izq].
const esquinas = ([y0, x0, y1, x1], iw, ih) => {
  const X0 = x0 * iw / 1000, X1 = x1 * iw / 1000, Y0 = y0 * ih / 1000, Y1 = y1 * ih / 1000;
  return [[X0, Y1], [X1, Y1], [X1, Y0], [X0, Y0]];
};
