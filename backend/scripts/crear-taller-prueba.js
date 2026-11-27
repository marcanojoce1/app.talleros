// Crea de una sola vez el taller de PRUEBA para los testers de Google Play:
// el taller, los administradores, técnicos, clientes y vehículos con avances.
//
// Uso (PowerShell, desde C:\talleros):
//   node backend\scripts\crear-taller-prueba.js https://taller.mjservices.app SUPERUSUARIO SUPERCLAVE
//
// Solo usa la API normal de TallerOS (igual que la app), así que no necesita acceso
// directo a la base de datos. Necesita Node 18 o superior (el mismo que ya usas).
// Si el taller ya existe, NO lo vuelve a crear ni duplica datos; solo completa los
// usuarios que falten. Al terminar escribe dos archivos en la carpeta actual:
//   credenciales-testers.txt  y  mensajes-testers.txt

const fs = require('fs');

const [, , URL_BASE, SUPER_USER, SUPER_PASS] = process.argv;
if (!URL_BASE || !SUPER_USER || !SUPER_PASS) {
  console.log('Uso: node backend\\scripts\\crear-taller-prueba.js https://taller.mjservices.app SUPERUSUARIO SUPERCLAVE');
  process.exit(1);
}
const BASE = URL_BASE.replace(/\/+$/, '');

const NOMBRE_TALLER = 'Taller Demo TallerOS';
const CLAVE_ADMIN = 'Taller2026';
const CLAVE_OTROS = 'Prueba2026';

// rol: admin | mecanico | cliente
const PERSONAS = [
  { rol: 'admin', n: 'José Marcano', usuario: 'jose.admin', correo: 'jose.marcano@logifit.pe', clave: CLAVE_ADMIN },
  { rol: 'admin', n: 'Soporte MJ Services', usuario: 'soporte', correo: 'soporte@mjservices.app', clave: CLAVE_ADMIN },
  { rol: 'mecanico', n: 'Gilbert Marcano', usuario: 'gilbert', correo: 'gilbertmarcano19@gmail.com', clave: CLAVE_OTROS },
  { rol: 'mecanico', n: 'José Rafael', usuario: 'joser', correo: 'joser11597@gmail.com', clave: CLAVE_OTROS },
  { rol: 'mecanico', n: 'Joce Marcano', usuario: 'joce', correo: 'marcanojoce@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Daisy Victoria', usuario: 'daisy', correo: 'Daisyvic@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Gabriela Marcano', usuario: 'gabriela', correo: 'Gabrieellamgmg@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Helli Marcano', usuario: 'helli', correo: 'hellimark11@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Karellys Marcano', usuario: 'karellys', correo: 'karellys.marcanoc@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Krilia Carvajal', usuario: 'krilia', correo: 'kriliacarvajal@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Kriliak Carvajal', usuario: 'kriliak', correo: 'kriliak.carvajal@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Carlos Marcano', usuario: 'carlos', correo: 'marcanogcarlosj@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Rubem Marcano', usuario: 'rubem', correo: 'marcanorubem12@gmail.com', clave: CLAVE_OTROS },
  { rol: 'cliente', n: 'Ricardo Alfonzo', usuario: 'ricardo', correo: 'ricardoalfonzocardona@gmail.com', clave: CLAVE_OTROS },
];

// Vehículos de prueba: [dueño (usuario), marca, modelo, año, placa, color, tipo, estado, progreso, técnico (usuario), motivo, avances[]]
const VEHICULOS = [
  ['daisy', 'Toyota', 'Corolla', 2015, 'AB123CD', 'Blanco', 'Automóvil', 'rep', 60, 'gilbert', 'Cambio de frenos y alineación', ['Se desmontaron las pastillas y los discos.', 'Frenos nuevos instalados, falta alinear.']],
  ['daisy', 'Chevrolet', 'Spark', 2018, 'AC456EF', 'Rojo', 'Automóvil', 'espera', 0, null, 'Revisión general', []],
  ['gabriela', 'Ford', 'Fiesta', 2012, 'AD789GH', 'Gris', 'Automóvil', 'wait', 40, 'joser', 'Cambio de bomba de agua', ['Se detectó fuga en la bomba de agua.', 'Esperando el repuesto, llega mañana.']],
  ['helli', 'Hyundai', 'Tucson', 2016, 'AE321IJ', 'Negro', 'Camioneta', 'rep', 35, 'joce', 'Servicio de motor', ['Se drenó el aceite y se cambió el filtro.']],
  ['karellys', 'Kia', 'Rio', 2019, 'AF654KL', 'Azul', 'Automóvil', 'term', 100, 'gilbert', 'Cambio de aceite y filtros', ['Servicio terminado. Ya puede retirar su vehículo.']],
  ['krilia', 'Nissan', 'Sentra', 2014, 'AG987MN', 'Plata', 'Automóvil', 'rep', 80, 'joser', 'Reparación del sistema eléctrico', ['Se reemplazó el alternador.', 'Se están probando las luces y el arranque.']],
  ['kriliak', 'Mazda', '3', 2017, 'AH147OP', 'Rojo', 'Automóvil', 'espera', 0, null, 'Diagnóstico de ruido en suspensión', []],
  ['carlos', 'Toyota', 'Hilux', 2013, 'AI258QR', 'Blanco', 'Camioneta', 'rep', 25, 'joce', 'Cambio de embrague', ['Se desarmó la caja para revisar el embrague.']],
  ['rubem', 'Honda', 'Civic', 2010, 'AJ369ST', 'Verde', 'Automóvil', 'ent', 100, 'gilbert', 'Afinación completa', ['Afinación terminada y vehículo entregado.']],
  ['ricardo', 'Jeep', 'Cherokee', 2011, 'AK741UV', 'Gris', 'Camioneta', 'reprog', 20, 'joser', 'Cambio de correa de distribución', ['Se reprogramó por falta de repuesto.']],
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
  const token = login.cuerpo.token;
  if (login.cuerpo.user.rol !== 'superadmin') { console.log('✗ Ese usuario no es superadministrador.'); process.exit(1); }

  // 1) Taller (se reutiliza si ya existe)
  const lista = await api('/api/talleres', {}, token);
  let taller = (lista.cuerpo || []).find((t) => t.nombre === NOMBRE_TALLER);
  let tallerNuevo = false;
  if (!taller) {
    const c = await api('/api/talleres', {
      method: 'POST',
      body: JSON.stringify({
        nombre: NOMBRE_TALLER, rubro: 'TALLER AUTOMOTRIZ', telefono: '+51 917 024 656',
        direccion: 'Lima, Perú', condiciones: 'Taller de demostración para pruebas de TallerOS.',
        pie: 'Gracias por probar TallerOS', logoTam: 100,
      }),
    }, token);
    if (!c.ok) { console.log('✗ No se pudo crear el taller: ' + ((c.cuerpo && c.cuerpo.error) || c.status)); process.exit(1); }
    taller = c.cuerpo; tallerNuevo = true;
    console.log('✓ Taller creado: ' + taller.nombre + ' (id ' + taller.id + ')');
  } else {
    console.log('• El taller ya existía (id ' + taller.id + '), se reutiliza.');
  }
  const tid = taller.id;

  // 2) Usuarios
  const resumen = [];
  for (const p of PERSONAS) {
    let r;
    if (p.rol === 'admin') {
      r = await api('/api/talleres/' + tid + '/admins', { method: 'POST', body: JSON.stringify({ nombre: p.n, usuario: p.usuario, correo: p.correo, password: p.clave }) }, token);
    } else {
      r = await api('/api/talleres/' + tid + '/cuenta', { method: 'POST', body: JSON.stringify({ nombre: p.n, usuario: p.usuario, correo: p.correo, password: p.clave, rol: p.rol }) }, token);
    }
    const estado = r.ok ? 'creado' : (r.status === 409 ? 'ya existía' : 'ERROR: ' + ((r.cuerpo && r.cuerpo.error) || r.status));
    resumen.push({ ...p, estado });
    console.log((r.ok ? '✓ ' : r.status === 409 ? '• ' : '✗ ') + p.rol.padEnd(9) + p.usuario.padEnd(12) + estado);
  }

  // 3) Clientes, técnicos y vehículos dentro del taller (solo si el taller es nuevo)
  if (tallerNuevo) {
    const clients = PERSONAS.filter((p) => p.rol === 'cliente').map((p, i) => ({ id: i + 1, n: p.n, ini: iniciales(p.n), gas: 0, usuario: p.usuario, correo: p.correo, tel: '' }));
    const colores = ['#2563EB', '#D97706', '#16A34A'];
    const mecanicos = PERSONAS.filter((p) => p.rol === 'mecanico').map((p, i) => ({ id: i + 1, n: p.n, ini: iniciales(p.n), c: colores[i % 3], rat: 5, base: 0, usuario: p.usuario, correo: p.correo, tel: '' }));
    const nombreDe = (usuario) => (PERSONAS.find((x) => x.usuario === usuario) || {}).n || null;
    const vehicles = VEHICULOS.map((v, i) => {
      const [dueno, marca, modelo, anio, plate, color, tipoVeh, status, progress, tec, motivo, avances] = v;
      const mech = tec ? nombreDe(tec) : null;
      return {
        id: i + 1, marca, modelo, anio, plate, color, tipoVeh, owner: nombreDe(dueno),
        model: marca + ' ' + modelo + ' ' + anio, ini: iniciales(marca + ' ' + modelo),
        status, progress, mech, motivo, cost: 0, recepcion: null, cerrada: status === 'ent', entregado: status === 'ent',
        recepDamages: [],
        advances: avances.map((t, k) => ({
          id: Date.now() + '-' + i + '-' + k, m: (mech || 'Técnico') + ' · ' + Math.min(100, Math.round(progress * (k + 1) / avances.length)) + '% completado',
          type: 'nota', ago: 'hace ' + (avances.length - k) + ' día(s)', t,
        })),
      };
    });
    const e = await api('/api/state?taller=' + tid, {
      method: 'PUT',
      body: JSON.stringify({ data: { config: { plan: 'premium', videoMinutosPorVehiculo: 10 }, clients, mecanicos, vehicles } }),
    }, token);
    console.log(e.ok ? '✓ Clientes, técnicos y ' + vehicles.length + ' vehículos de prueba cargados' : '✗ No se pudieron cargar los datos del taller: ' + ((e.cuerpo && e.cuerpo.error) || e.status));
  } else {
    console.log('• Como el taller ya existía, no se tocaron sus vehículos ni clientes.');
  }

  // 4) Archivos de salida
  const rolTxt = { admin: 'Administrador', mecanico: 'Técnico', cliente: 'Cliente' };
  const cred = ['TALLER: ' + NOMBRE_TALLER, ''].concat(resumen.map((p) => [rolTxt[p.rol].padEnd(14), p.usuario.padEnd(10), p.clave.padEnd(12), p.correo].join('  '))).join('\n');
  fs.writeFileSync('credenciales-testers.txt', 'USUARIOS DE PRUEBA — TallerOS\n' + cred + '\n');
  const msg = resumen.map((p) => [
    '--- ' + p.n + ' (' + rolTxt[p.rol] + ') ---',
    'Hola ' + p.n.split(' ')[0] + ', ya puedes entrar a TallerOS.',
    'Usuario: ' + p.usuario,
    'Contraseña: ' + p.clave,
    p.rol === 'admin' ? '' : 'La primera vez te pedirá cambiar la contraseña por una tuya.',
    'Taller: ' + NOMBRE_TALLER,
    '',
  ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n')).join('\n');
  fs.writeFileSync('mensajes-testers.txt', msg + '\n');
  console.log('\nListo. Se escribieron credenciales-testers.txt y mensajes-testers.txt en esta carpeta.');
})().catch((e) => { console.log('✗ Error inesperado: ' + e.message); process.exit(1); });
