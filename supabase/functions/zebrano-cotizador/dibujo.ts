// @ts-nocheck
// v84 (07/12/2026): "render" exacto sin IA. Los módulos se dibujan en perspectiva sobre la foto del lugar con sus medidas,
// puertas, cajones y huecos reales (secciones de abajo hacia arriba). La IA cambiaba puertas, medidas y artefactos.
// Misma ubicación que el plano técnico (generarSVG) y que SuperposicionFoto.jsx.
import { initWasm, Resvg } from "npm:@resvg/resvg-wasm@2.6.2";

export function layoutPared(mods) {
  const esAlac = (m) => /alacena|a[eé]reo/i.test(`${m.familia ?? ""} ${m.nombre ?? ""}`);
  const colTop = Math.max(0, ...mods.filter((m) => !esAlac(m) && Number(m.alto_mm) >= 1500).map((m) => Number(m.alto_mm)));
  let xA = 0, xB = 0;
  const cajas = [];
  for (const m of mods.flatMap((m) => Array.from({ length: Math.max(1, Number(m.cantidad) || 1) }, () => m))) {
    const w = Number(m.ancho_mm) || 0, h = Number(m.alto_mm) || 0;
    if (esAlac(m)) { const y = /heladera/i.test(m.nombre ?? "") ? 1800 : colTop && colTop - h >= 1300 ? colTop - h : 1450; cajas.push({ m, x: xA, y, w, h, alac: true }); xA += w; }
    else if (h >= 1500) { const x = Math.max(xA, xB); cajas.push({ m, x, y: 0, w, h }); xA = xB = x + w; }
    else { cajas.push({ m, x: xB, y: 0, w, h }); xB += w; }
  }
  return { cajas, W: Math.max(1, ...cajas.map((c) => c.x + c.w)), H: Math.max(1, ...cajas.map((c) => c.y + c.h)) };
}

// Cuadrado unidad -> cuadrilátero (Heckbert). Puntos: [abajo-izq, abajo-der, arriba-der, arriba-izq].
export function homografia([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = den ? (dx3 * dy2 - dx2 * dy3) / den : 0, h = den ? (dx1 * dy3 - dx3 * dy1) / den : 0;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u, v) => { const z = g * u + h * v + 1; return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z]; };
}

// Secciones de abajo hacia arriba: [{tipo:"cajon"|"puertas"|"hueco"|"abierto", alto_mm, puertas}].
// Sin secciones: cajones abajo (franjas iguales en la mitad de abajo si también hay puertas) y puertas en el resto.
export function seccionesDe(m, h) {
  const s = Array.isArray(m.secciones) ? m.secciones.filter((x) => Number(x.alto_mm) > 0) : [];
  if (!s.length) {
    const pu = Number(m.puertas) || 0, cj = Number(m.cajones) || 0;
    if (cj) for (let i = 0; i < cj; i++) s.push({ tipo: "cajon", alto_mm: (pu ? h / 2 : h) / cj });
    if (pu || !cj) s.push({ tipo: pu ? "puertas" : "abierto", alto_mm: cj ? h / 2 : h, puertas: pu });
  }
  const tot = s.reduce((a, x) => a + Number(x.alto_mm), 0) || 1;
  return s.map((x) => ({ ...x, alto_mm: Number(x.alto_mm) * h / tot })); // se ajusta al alto real del módulo
}

// Frentes (rectángulos en mm de la pared, y hacia arriba) de un módulo ya ubicado.
export function frentes(c) {
  const out = [], G = 3, z = Number(c.m.zocalo_mm) || 0; // G: luz entre frentes
  if (z) out.push({ t: "zocalo", x: c.x, y: c.y, w: c.w, h: z });
  let y = c.y + z;
  for (const s of seccionesDe(c.m, c.h - z)) {
    const n = s.tipo === "puertas" ? Math.max(1, Number(s.puertas) || 1) : 1;
    for (let k = 0; k < n; k++) out.push({ t: s.tipo, x: c.x + c.w * k / n + G, y: y + G, w: c.w / n - 2 * G, h: s.alto_mm - 2 * G, k, n, alac: c.alac });
    y += s.alto_mm;
  }
  return out;
}

const poly = (q, x, y, w, h) => [q(x, y), q(x + w, y), q(x + w, y + h), q(x, y + h)].join(" ");

// SVG del tamaño de la foto: la foto de fondo (data URI) y el mueble encima, en perspectiva.
export function svgSobreFoto(foto, iw, ih, pts, mods) {
  const { cajas, W, H } = layoutPared(mods);
  const P = homografia(pts), q = (x, y) => P(x / W, y / H).map((v) => v.toFixed(1)).join(",");
  const sw = Math.max(1.2, iw / 900);
  let s = "";
  for (const c of cajas) {
    s += `<polygon points="${poly(q, c.x, c.y - 15, c.w + 25, c.h)}" fill="#000" fill-opacity=".16"/>`; // sombra
    s += `<polygon points="${poly(q, c.x, c.y, c.w, c.h)}" fill="#dcdcd8" stroke="#8d8d88" stroke-width="${sw}"/>`; // casco
    for (const f of frentes(c)) {
      if (f.t === "zocalo") { s += `<polygon points="${poly(q, f.x, f.y, f.w, f.h)}" fill="#bdbdb8"/>`; continue; }
      if (f.t === "hueco") { // hueco de microondas u horno: oscuro con marco
        s += `<polygon points="${poly(q, f.x, f.y, f.w, f.h)}" fill="#3a3a3a" stroke="#8d8d88" stroke-width="${sw}"/>`;
        s += `<polygon points="${poly(q, f.x + 25, f.y + 18, f.w - 50, f.h - 36)}" fill="#1b1b1b"/>`;
        continue;
      }
      s += `<polygon points="${poly(q, f.x, f.y, f.w, f.h)}" fill="${f.t === "abierto" ? "#cfcfca" : "#f6f6f3"}" stroke="#9c9c97" stroke-width="${sw}"/>`;
      s += `<polygon points="${poly(q, f.x, f.y + f.h * 0.6, f.w, f.h * 0.4)}" fill="#fff" fill-opacity=".35"/>`; // brillo arriba
      if (f.t === "cajon") s += `<polyline points="${q(f.x + f.w * 0.35, f.y + f.h - 25)} ${q(f.x + f.w * 0.65, f.y + f.h - 25)}" stroke="#6b6b66" stroke-width="${sw * 2.2}" stroke-linecap="round" fill="none"/>`;
      if (f.t === "puertas") { // tirador vertical del lado que abre: par = se encuentran en el medio
        const der = f.n === 1 || f.k % 2 === 0, L = Math.min(160, f.h * 0.3);
        const tx = der ? f.x + f.w - 30 : f.x + 30, ty = f.alac ? f.y + 40 : f.y + f.h - 40 - L;
        s += `<polyline points="${q(tx, ty)} ${q(tx, ty + L)}" stroke="#6b6b66" stroke-width="${sw * 2.2}" stroke-linecap="round" fill="none"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${iw}" height="${ih}" viewBox="0 0 ${iw} ${ih}"><image href="${foto}" xlink:href="${foto}" x="0" y="0" width="${iw}" height="${ih}"/>${s}</svg>`;
}

// Ancho y alto de un JPEG o PNG sin decodificarlo.
export function tamImagen(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return [(b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]];
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const mk = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
    i += 2 + len;
  }
  return null;
}

// Dónde va el mueble en la foto: los 4 puntos marcados en la web (contexto_extra.superposicion[url]) o, si no hay,
// una estimación de un modelo de visión. Se guardan para que el dibujo no cambie entre una vuelta y otra.
async function estimarPuntos(callLLM, b64, ct, iw, ih, mods, W, H) {
  const desc = mods.map((m) => `${m.nombre} ${m.ancho_mm}x${m.alto_mm} mm${m.ubicacion ? ` (${m.ubicacion})` : ""}`).join("; ");
  const sys = `You locate where new custom furniture will be installed in a photo of a room. Return ONLY JSON {"bl":[x,y],"br":[x,y],"tr":[x,y],"tl":[x,y]} with coordinates normalized 0-1000 (x from the left edge, y from the top edge of the image).`;
  const txt = `The furniture of this wall occupies a flat rectangle ON ONE WALL, ${W} mm wide and ${H} mm tall, whose bottom edge is at FLOOR level (even if the floor is hidden by a counter; points may be outside the image) and whose top edge is ${H} mm above the floor. Modules left to right: ${desc}. Give the four corners of that rectangle as they appear in the photo, following the wall's perspective: bottom-left, bottom-right, top-right, top-left. Use the tiles, ceiling line, doors and corners as scale.`;
  const r = await callLLM([{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: ct, data: b64 } }, { type: "text", text: txt }] }], sys);
  const p = r.parsed;
  if (!p?.bl || !p?.br || !p?.tr || !p?.tl) throw new Error(`No se pudo ubicar el mueble en la foto (${r.apiError ?? "respuesta sin puntos"})`);
  return [p.bl, p.br, p.tr, p.tl].map(([x, y]) => [Number(x) * iw / 1000, Number(y) * ih / 1000]);
}

let resvgListo = null;
// Una sola imagen con una pared debajo de la otra (el APK muestra una imagen). ancho: px de salida.
export async function dibujarParedes({ sb, sid, fotos, mods, callLLM, subir, ancho = 1200 }) {
  resvgListo ??= initWasm(fetch("https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  await resvgListo;
  const { data: s } = await sb.from("cotizacion_sesiones").select("contexto_extra").eq("id", sid).maybeSingle();
  const cx = s?.contexto_extra ?? {}, sup = { ...(cx.superposicion ?? {}) };
  const ps = [...new Set(mods.map((m) => m.pared || ""))];
  const partes = (await Promise.all(fotos.map(async (url, k) => {
    const ms = fotos.length === 1 ? mods : mods.filter((m) => (m.pared || "") === ps[k]);
    if (!ms.length) return null;
    const r = await fetch(url); if (!r.ok) throw new Error(`Foto ${k + 1}: HTTP ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer()), ct = r.headers.get("content-type")?.startsWith("image/png") ? "image/png" : "image/jpeg";
    const t = tamImagen(b); if (!t) throw new Error(`Foto ${k + 1}: formato no reconocido`);
    let b64 = ""; for (let i = 0; i < b.length; i += 32768) b64 += String.fromCharCode(...b.subarray(i, i + 32768)); b64 = btoa(b64);
    const { W, H } = layoutPared(ms);
    if (!Array.isArray(sup[url]) || sup[url].length !== 4) sup[url] = await estimarPuntos(callLLM, b64, ct, t[0], t[1], ms, W, H);
    return { svg: svgSobreFoto(`data:${ct};base64,${b64}`, t[0], t[1], sup[url], ms), iw: t[0], ih: t[1] };
  }))).filter(Boolean);
  await sb.from("cotizacion_sesiones").update({ contexto_extra: { ...cx, superposicion: sup } }).eq("id", sid);
  let y = 0, cuerpo = "";
  for (const p of partes) { const h = Math.round(p.ih * ancho / p.iw); cuerpo += `<svg x="0" y="${y}" width="${ancho}" height="${h}" viewBox="0 0 ${p.iw} ${p.ih}">${p.svg.replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>`; y += h + 12; }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${ancho}" height="${y - 12}" viewBox="0 0 ${ancho} ${y - 12}"><rect width="100%" height="100%" fill="#fff"/>${cuerpo}</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: "width", value: ancho } }).render().asPng();
  return await subir(sb, png, "image/png");
}
