// Crea SOLO los vehículos de prueba dentro de un taller que ya existe.
// No crea usuarios, ni actas de recepción, ni avances: eso lo haces tú en la app.
//
// Antes de usarlo: crea el taller y registra tus clientes en la app.
// Los vehículos se reparten entre los clientes que ya existan en ese taller.
//
// Uso (PowerShell, desde C:\talleros):
//   node backend\scripts\crear-vehiculos-prueba.js https://taller.mjservices.app SUPERUSUARIO SUPERCLAVE "Taller Demo TallerOS"
// (el nombre del taller es opcional; por defecto usa "Taller Demo TallerOS")
//
// Es seguro repetirlo: si una placa ya está en el taller, la salta.

const [, , URL_BASE, SUPER_USER, SUPER_PASS, NOMBRE_ARG] = process.argv;
if (!URL_BASE || !SUPER_USER || !SUPER_PASS) {
  console.log('Uso: node backend\\scripts\\crear-vehiculos-prueba.js https://taller.mjservices.app SUPERUSUARIO SUPERCLAVE "Nombre del taller"');
  process.exit(1);
}
const BASE = URL_BASE.replace(/\/+$/, '');
const NOMBRE_TALLER = NOMBRE_ARG || 'Taller Demo TallerOS';

// [marca, modelo, año, placa, color, tipo]
const VEHICULOS = [
  ['Toyota', 'Corolla', 2015, 'AB123CD', 'Blanco', 'Automóvil'],
  ['Chevrolet', 'Spark', 2018, 'AC456EF', 'Rojo', 'Automóvil'],
  ['Ford', 'Fiesta', 2012, 'AD789GH', 'Gris', 'Automóvil'],
  ['Hyundai', 'Tucson', 2016, 'AE321IJ', 'Negro', 'Camioneta / SUV'],
  ['Kia', 'Rio', 2019, 'AF654KL', 'Azul', 'Automóvil'],
  ['Nissan', 'Sentra', 2014, 'AG987MN', 'Plata', 'Automóvil'],
  ['Mazda', '3', 2017, 'AH147OP', 'Rojo', 'Automóvil'],
  ['Toyota', 'Hilux', 2013, 'AI258QR', 'Blanco', 'Camioneta / SUV'],
  ['Honda', 'Civic', 2010, 'AJ369ST', 'Verde', 'Automóvil'],
  ['Jeep', 'Cherokee', 2011, 'AK741UV', 'Gris', 'Camioneta / SUV'],
];

async function api(ruta, opciones = {}, token) {
  const r = await fetch(BASE + ruta, {
    ...opciones,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  });
  let cuerpo = null;
  try { cuerpo = await r.json(); } catch (e) { /* sin cuerpo */ }
  return { ok: r.ok, status: r.status, cuerpo };
}
const iniciales = (t) => String(t).trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();

(async () => {
  console.log('Entrando como superadministrador…');
  const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ usuario: SUPER_USER, password: SUPER_PASS }) });
  if (!login.ok) { console.log('✗ No se pudo entrar: ' + ((login.cuerpo && login.cuerpo.error) || login.status)); process.exit(1); }
  if (login.cuerpo.user.rol !== 'superadmin') { console.log('✗ Ese usuario no es superadministrador.'); process.exit(1); }
  const token = login.cuerpo.token;

  const lista = await api('/api/talleres', {}, token);
  const taller = (lista.cuerpo || []).find((t) => t.nombre === NOMBRE_TALLER);
  if (!taller) { console.log('✗ No encuentro el taller "' + NOMBRE_TALLER + '". Créalo primero en la app, o pásalo como último dato entre comillas.'); process.exit(1); }

  const est = await api('/api/state?taller=' + taller.id, {}, token);
  const data = (est.cuerpo && est.cuerpo.data) || {};
  const clientes = (data.clients || []).filter((c) => c && c.n);
  if (!clientes.length) { console.log('✗ El taller todavía no tiene clientes. Registra tus clientes en la app y vuelve a ejecutar esto.'); process.exit(1); }

  const existentes = data.vehicles || [];
  const placas = new Set(existentes.map((v) => String(v.plate || '').toUpperCase()));
  let siguienteId = existentes.reduce((m, v) => Math.max(m, Number(v.id) || 0), 0) + 1;

  const nuevos = [];
  let omitidos = 0;
  VEHICULOS.forEach(([marca, modelo, anio, plate, color, tipoVeh], i) => {
    if (placas.has(plate)) { omitidos++; return; }
    nuevos.push({
      id: siguienteId++, marca, modelo, anio, plate, color, tipoVeh,
      owner: clientes[i % clientes.length].n,
      model: marca + ' ' + modelo + ' ' + anio, ini: iniciales(marca + ' ' + modelo),
      status: 'espera', progress: 0, mech: null, motivo: 'Por definir', cost: 0,
      recepcion: null, cerrada: false, recepDamages: [], advances: [],
    });
  });

  if (!nuevos.length) { console.log('• Todos esos vehículos ya estaban en el taller. No se cambió nada.'); return; }
  const e = await api('/api/state?taller=' + taller.id, { method: 'PUT', body: JSON.stringify({ data: { vehicles: nuevos } }) }, token);
  if (!e.ok) { console.log('✗ No se pudieron guardar los vehículos: ' + ((e.cuerpo && e.cuerpo.error) || e.status)); process.exit(1); }

  console.log('✓ ' + nuevos.length + ' vehículos creados en "' + taller.nombre + '"' + (omitidos ? ' (' + omitidos + ' ya existían)' : '') + ':');
  nuevos.forEach((v) => console.log('   ' + v.plate.padEnd(9) + v.model.padEnd(24) + '→ ' + v.owner));
})().catch((e) => { console.log('✗ Error inesperado: ' + e.message); process.exit(1); });
