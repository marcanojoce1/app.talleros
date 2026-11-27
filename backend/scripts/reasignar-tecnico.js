// Cambia el técnico de una orden que ya está en reparación (cuando el acta ya no se puede editar).
//
// Uso (PowerShell, desde C:\talleros):
//   node backend\scripts\reasignar-tecnico.js https://taller.mjservices.app TU_USUARIO TU_CLAVE PLACA
//   node backend\scripts\reasignar-tecnico.js https://taller.mjservices.app TU_USUARIO TU_CLAVE PLACA "Nombre del técnico" "Nombre del taller"
//
// Si no pones el nombre del técnico, se asigna el usuario con el que entras (tú, si eres Administrador y Técnico).
// Usa la misma vía que la app, así que no toca la base de datos directamente. No cambia el estado,
// el avance, el acta ni las fotos: solo el técnico, y deja una nota en el historial de la orden.

const [, , URL_BASE, USUARIO, CLAVE, PLACA, TECNICO_ARG, TALLER_ARG] = process.argv;
if (!URL_BASE || !USUARIO || !CLAVE || !PLACA) {
  console.log('Uso: node backend\\scripts\\reasignar-tecnico.js https://taller.mjservices.app USUARIO CLAVE PLACA ["Técnico"] ["Taller"]');
  process.exit(1);
}
const BASE = URL_BASE.replace(/\/+$/, '');

async function api(ruta, opciones = {}, token) {
  const r = await fetch(BASE + ruta, {
    ...opciones,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  });
  let cuerpo = null;
  try { cuerpo = await r.json(); } catch (e) { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, cuerpo };
}
const norm = (t) => String(t == null ? '' : t).trim().toUpperCase().replace(/[\s-]/g, '');

(async () => {
  const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ usuario: USUARIO, password: CLAVE }) });
  if (!login.ok) { console.log('✗ No se pudo entrar: ' + ((login.cuerpo && login.cuerpo.error) || login.status)); process.exit(1); }
  const token = login.cuerpo.token;
  const yo = login.cuerpo.user || {};
  const talleres = login.cuerpo.talleres || [];
  if (!talleres.length) { console.log('✗ Tu usuario no tiene talleres asignados.'); process.exit(1); }

  let candidatos = talleres;
  if (TALLER_ARG) candidatos = talleres.filter((t) => t.nombre === TALLER_ARG);
  if (!candidatos.length) { console.log('✗ No encuentro el taller "' + TALLER_ARG + '".'); process.exit(1); }

  let taller = null, data = null, veh = null;
  for (const t of candidatos) {
    const est = await api('/api/state?taller=' + t.id, {}, token);
    const d = (est.cuerpo && est.cuerpo.data) || {};
    const v = (d.vehicles || []).find((x) => norm(x.plate) === norm(PLACA));
    if (v) { taller = t; data = d; veh = v; break; }
  }
  if (!veh) { console.log('✗ No encontré ningún vehículo con la placa ' + PLACA + '.'); process.exit(1); }

  const tecnico = (TECNICO_ARG || yo.nombre || '').trim();
  if (!tecnico) { console.log('✗ No sé qué técnico asignar. Escríbelo entre comillas al final.'); process.exit(1); }
  const existe = (data.mecanicos || []).some((m) => m.n === tecnico);
  if (!existe) console.log('⚠ "' + tecnico + '" no está en la lista de técnicos del taller (se asigna igual). Si eres Administrador y Técnico, marca esa casilla en Usuarios y accesos.');

  console.log('Vehículo: ' + (veh.model || veh.marca) + ' · ' + veh.plate + ' · estado "' + veh.status + '" · técnico actual: ' + (veh.mech || 'sin asignar'));
  if (veh.mech === tecnico) { console.log('• Ya estaba asignado a ' + tecnico + '. No se cambió nada.'); return; }

  const nota = { t: 'Técnico reasignado', m: 'Administración · ' + (veh.mech || 'sin asignar') + ' → ' + tecnico, type: 'nota', ago: 'ahora' };
  const e = await api('/api/state?taller=' + taller.id, {
    method: 'PUT',
    body: JSON.stringify({ data: { vehicles: [{ id: veh.id, mech: tecnico, advances: [...(veh.advances || []), nota] }] } }),
  }, token);
  if (!e.ok) { console.log('✗ No se pudo guardar: ' + ((e.cuerpo && e.cuerpo.error) || e.status)); process.exit(1); }
  console.log('✓ Listo. Ahora el técnico de ' + veh.plate + ' es: ' + tecnico);
  console.log('  Abre la app en modo técnico y desliza hacia abajo para actualizar; debe aparecer en "Mis trabajos".');
})().catch((e) => { console.log('✗ Error inesperado: ' + e.message); process.exit(1); });
