// @ts-nocheck
// v85 (07/12/2026): "render" exacto sin IA; lo dibuja la app (copia en zebrano-app/src/lib/dibujo.js) sobre cada foto con las 4 esquinas marcadas.
// v84: Los módulos se dibujan en perspectiva sobre la foto del lugar con sus medidas,
// puertas, cajones y huecos reales (secciones de abajo hacia arriba). La IA cambiaba puertas, medidas y artefactos.
// Misma ubicación que el plano técnico (generarSVG) y que SuperposicionFoto.jsx.

export function layoutPared(mods) {
  const esAlac = (m) => Number(m.alto_mm) < 1500 && /alacena|a[eé]reo/i.test(`${m.familia ?? ""} ${m.nombre ?? ""}`); // v88: "Torre ... + alacena" es columna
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

// v87: silueta de cada módulo en la foto (para recortar el render de IA y dejar el fondo idéntico a la foto).
export function contornos(pts, mods) {
  const { cajas, W, H } = layoutPared(mods);
  const P = homografia(pts), q = (x, y) => P(x / W, y / H).map((v) => v.toFixed(1)).join(",");
  return cajas.map((c) => [q(c.x, c.y), q(c.x + c.w, c.y), q(c.x + c.w, c.y + c.h), q(c.x, c.y + c.h)].join(" "));
}
