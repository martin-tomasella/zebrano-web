// node docs/alfred-core/oficina-chat.check.mjs — prueba el trabajador sin red: respuesta válida, JSON roto, ejecutor caído y repaso.
import assert from 'node:assert/strict';
import { atender, ultimoJSON } from './oficina-chat.js';

assert.deepEqual(ultimoJSON('pienso...\n{"respuesta":"hola","guardar":[]}'), { respuesta: 'hola', guardar: [] });
assert.equal(ultimoJSON('sin json'), null);

const enviados = [];
const salidas = { a: '{"respuesta":"Dale, lo guardo.","guardar":[{"tipo":"instruccion","texto":"x"}],"propuestas":[]}', b: 'no es JSON', r: '{"resumen":"ayer nada","guardar":[],"propuestas":[]}' };
const h = await atender({
  leer: async () => ({ mensajes: [{ id: 1, prompt: 'a' }, { id: 2, prompt: 'b' }, { id: 3, prompt: 'caido' }], repasos: [{ agente: 'nogal', prompt: 'r' }, { agente: 'roble', prompt: 'r' }] }),
  pensar: async (p) => { if (p === 'caido') throw new Error('el ejecutor no respondió (HTTP 502)'); return salidas[p]; },
  responder: async (b) => { enviados.push(b); return { ok: true }; },
});
assert.deepEqual(h, { respondidos: 1, fallos: 2, repasos: 1 });
assert.equal(enviados[0].salida.respuesta, 'Dale, lo guardo.');
assert.deepEqual(enviados[1], { mensaje_id: 2, error: 'Claude no devolvió una respuesta válida' });
assert.deepEqual(enviados[2], { mensaje_id: 3, error: 'el ejecutor no respondió (HTTP 502)' });
assert.equal(enviados[3].repaso, 'nogal'); // un repaso por vuelta
assert.equal(enviados.length, 4);
console.log('oficina-chat: ok');
