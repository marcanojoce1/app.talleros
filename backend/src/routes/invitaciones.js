// Invitaciones por enlace / QR: el administrador comparte un enlace (uno para CLIENTES y otro para TÉCNICOS).
// La persona instala la app desde Google Play, se registra ella misma y queda en el taller correcto con el rol correcto.
//  - Cliente: queda activo de inmediato.
//  - Técnico: queda PENDIENTE de aprobación hasta que el administrador lo apruebe.
const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { query } = require('../db');
const { hashPassword, checkPassword, auth } = require('../auth');
const { enviarPushVarios } = require('../services/push');
const { registrar } = require('../audit');

const router = express.Router();          // /api/invitaciones
const landing = express.Router();         // /unirse/:token  (página pública)
const DIAS_VIGENCIA = 7;
const PLAY_ID = 'com.talleros.app';
// Especialidades base (las mismas que ve el administrador); "Otros" deja escribir una propia
const ESPECIALIDADES_BASE = [
  'Mecánica general', 'Motor', 'Frenos', 'Suspensión y dirección', 'Electricidad automotriz (electricista)',
  'Cajas automáticas', 'Transmisión mecánica (cajas sincrónicas)', 'Inyección y diagnóstico electrónico (scanner)',
  'Aire acondicionado', 'Latonería y pintura', 'Alineación y balanceo', 'Cauchos y rines', 'Cambio de aceite y lubricación',
  'Radiadores y enfriamiento', 'Escape y silenciadores', 'Embrague', 'Diésel y camiones', 'Soldadura y tornería',
];
const unicos = (arr) => { const v = new Set(); return arr.filter((x) => { const k = String(x || '').trim().toLowerCase(); if (!k || v.has(k)) return false; v.add(k); return true; }); };

// ---------- tabla (se crea sola, sirve para SQLite y PostgreSQL) ----------
let listo = null;
function asegurar() {
  if (!listo) {
    listo = (async () => {
      await query(`CREATE TABLE IF NOT EXISTS invitaciones (
        token TEXT PRIMARY KEY, taller_id INTEGER NOT NULL, rol TEXT NOT NULL, creado_por INTEGER,
        expira_en TEXT NOT NULL, activo INTEGER NOT NULL DEFAULT 1, usos INTEGER NOT NULL DEFAULT 0, creado_en TEXT)`);
      await query('CREATE TABLE IF NOT EXISTS invitaciones_config (taller_id INTEGER PRIMARY KEY, aprobar_tecnicos INTEGER NOT NULL DEFAULT 1)');
      try { await query('ALTER TABLE invitaciones_config ADD COLUMN aprobar_clientes INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* ya existe */ }
      try { await query('ALTER TABLE usuarios ADD COLUMN estado_registro TEXT'); } catch (e) { /* ya existe */ }
    })().catch((e) => { listo = null; throw e; });
  }
  return listo;
}

const ROLES = { cliente: 'cliente', tecnico: 'mecanico', mecanico: 'mecanico' };
const ETIQ = { cliente: 'cliente', mecanico: 'técnico' };

function baseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const host = req.get('host') || '';
  const local = /localhost|127\.0\.0\.1|^192\.168\./.test(host);
  return (local ? 'http://' : 'https://') + host;
}
const urlInvitacion = (req, token) => baseUrl(req) + '/unirse/' + token;
const urlPlay = (token) => `https://play.google.com/store/apps/details?id=${PLAY_ID}&referrer=${encodeURIComponent('inv=' + token)}`;
const nuevoToken = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin letras/números que se confunden
  const b = crypto.randomBytes(8); let t = '';
  for (let i = 0; i < 8; i++) t += abc[b[i] % abc.length];
  return t;
};

async function puedeGestionar(user, tallerId) {
  if (user.rol === 'superadmin') return true;
  if (user.rol !== 'administrador') return false;
  const r = await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [tallerId, user.id]);
  return !!r.rows[0];
}
// ¿El administrador exige aprobar a los técnicos que se registran? (por defecto sí)
// rol 'mecanico' (por defecto sí exige aprobar) o 'cliente' (por defecto entra directo)
async function exigeAprobacion(tallerId, rol) {
  await asegurar();
  const r = (await query('SELECT aprobar_tecnicos, aprobar_clientes FROM invitaciones_config WHERE taller_id=$1', [tallerId])).rows[0];
  if (rol === 'cliente') return r ? Number(r.aprobar_clientes) !== 0 : false;
  return r ? Number(r.aprobar_tecnicos) !== 0 : true;
}
async function especialidadesTaller(tallerId) {
  const d = (await leerEstado(tallerId)) || {};
  return unicos([...ESPECIALIDADES_BASE, ...((d.config && d.config.especialidades) || [])]).concat('Otros');
}
async function configTaller(tallerId) { return { aprobarTecnicos: await exigeAprobacion(tallerId, 'mecanico'), aprobarClientes: await exigeAprobacion(tallerId, 'cliente') }; }
async function invitacionValida(token) {
  await asegurar();
  const t = String(token || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(t)) return null;
  const inv = (await query('SELECT * FROM invitaciones WHERE token=$1', [t])).rows[0];
  if (!inv || Number(inv.activo) !== 1 || new Date(inv.expira_en) < new Date()) return null;
  const tl = (await query('SELECT id, nombre, logo, activo FROM talleres WHERE id=$1', [inv.taller_id])).rows[0];
  if (!tl || Number(tl.activo) === 0) return null;
  return { ...inv, token: t, tallerNombre: tl.nombre, logo: tl.logo || null };
}

// ---------- estado del taller (JSON) ----------
async function leerEstado(tallerId) {
  const r = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
  if (!r) return null;
  let d = r.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
  return d || {};
}
async function guardarEstado(tallerId, d) {
  const ex = (await query('SELECT 1 FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
  if (ex) await query('UPDATE app_state SET data=$2, updated_at=CURRENT_TIMESTAMP WHERE taller_id=$1', [tallerId, JSON.stringify(d)]);
  else await query('INSERT INTO app_state (taller_id, data, updated_at) VALUES ($1,$2,CURRENT_TIMESTAMP)', [tallerId, JSON.stringify(d)]);
}
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const inits = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('');
const nid = (arr) => Math.max(0, ...(arr || []).map((x) => +x.id || 0)) + 1;

// =====================================================================
// ADMIN: crear / reutilizar / desactivar el enlace
// =====================================================================
router.post('/', auth, async (req, res) => {
  await asegurar();
  const tallerId = Number(req.body.tallerId); const rol = ROLES[String(req.body.rol || '').toLowerCase()];
  if (!tallerId || !rol) return res.status(400).json({ error: 'Faltan datos (taller y tipo: cliente o técnico)' });
  if (!(await puedeGestionar(req.user, tallerId))) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  let inv = null;
  if (!req.body.nuevo) {
    const rows = (await query('SELECT * FROM invitaciones WHERE taller_id=$1 AND rol=$2 AND activo=1 ORDER BY creado_en DESC', [tallerId, rol])).rows;
    inv = rows.find((x) => new Date(x.expira_en).getTime() - Date.now() > 24 * 3600 * 1000) || null;   // reutiliza si le queda más de 1 día
  }
  if (!inv) {
    await query('UPDATE invitaciones SET activo=0 WHERE taller_id=$1 AND rol=$2', [tallerId, rol]);
    const token = nuevoToken();
    const expira = new Date(Date.now() + DIAS_VIGENCIA * 24 * 3600 * 1000).toISOString();
    await query('INSERT INTO invitaciones (token, taller_id, rol, creado_por, expira_en, activo, usos, creado_en) VALUES ($1,$2,$3,$4,$5,1,0,$6)',
      [token, tallerId, rol, req.user.id, expira, new Date().toISOString()]);
    inv = { token, expira_en: expira, usos: 0, rol };
    registrar({ req, accion: 'Creó enlace de invitación (' + ETIQ[rol] + ')', modulo: 'usuarios', detalle: token, taller_id: tallerId });
  }
  res.json({
    ok: true, token: inv.token, rol, etiqueta: ETIQ[rol], url: urlInvitacion(req, inv.token), play: urlPlay(inv.token),
    qr: baseUrl(req) + '/api/invitaciones/' + inv.token + '/qr.png', expira: inv.expira_en, usos: Number(inv.usos) || 0,
    ...(await configTaller(tallerId)),
  });
});

// Casilla del administrador: "¿Aprobar técnicos cuando se registren?"
router.get('/config', auth, async (req, res) => {
  const tallerId = Number(req.query.tallerId);
  if (!tallerId) return res.status(400).json({ error: 'Falta el taller' });
  if (!(await puedeGestionar(req.user, tallerId))) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  res.json({ ok: true, ...(await configTaller(tallerId)) });
});
router.post('/config', auth, async (req, res) => {
  await asegurar();
  const tallerId = Number(req.body.tallerId);
  if (!tallerId) return res.status(400).json({ error: 'Falta el taller' });
  if (!(await puedeGestionar(req.user, tallerId))) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  const act = await configTaller(tallerId);
  const t = req.body.aprobarTecnicos === undefined ? act.aprobarTecnicos : !!req.body.aprobarTecnicos;
  const c = req.body.aprobarClientes === undefined ? act.aprobarClientes : !!req.body.aprobarClientes;
  const ex = (await query('SELECT 1 FROM invitaciones_config WHERE taller_id=$1', [tallerId])).rows[0];
  if (ex) await query('UPDATE invitaciones_config SET aprobar_tecnicos=$2, aprobar_clientes=$3 WHERE taller_id=$1', [tallerId, t ? 1 : 0, c ? 1 : 0]);
  else await query('INSERT INTO invitaciones_config (taller_id, aprobar_tecnicos, aprobar_clientes) VALUES ($1,$2,$3)', [tallerId, t ? 1 : 0, c ? 1 : 0]);
  registrar({ req, accion: 'Registro por enlace — técnicos: ' + (t ? 'aprobar a mano' : 'automático') + ' · clientes: ' + (c ? 'aprobar a mano' : 'automático'), modulo: 'usuarios', taller_id: tallerId });
  res.json({ ok: true, aprobarTecnicos: t, aprobarClientes: c });
});

router.post('/desactivar', auth, async (req, res) => {
  await asegurar();
  const tallerId = Number(req.body.tallerId); const rol = ROLES[String(req.body.rol || '').toLowerCase()];
  if (!tallerId || !rol) return res.status(400).json({ error: 'Faltan datos' });
  if (!(await puedeGestionar(req.user, tallerId))) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  await query('UPDATE invitaciones SET activo=0 WHERE taller_id=$1 AND rol=$2', [tallerId, rol]);
  registrar({ req, accion: 'Desactivó enlace de invitación (' + ETIQ[rol] + ')', modulo: 'usuarios', taller_id: tallerId });
  res.json({ ok: true });
});

// Aprobar / rechazar a un técnico que se registró por enlace
router.post('/aprobar', auth, async (req, res) => {
  await asegurar();
  const tallerId = Number(req.body.tallerId); const usuario = String(req.body.usuario || '').trim(); const aprobar = req.body.aprobar !== false;
  if (!tallerId || !usuario) return res.status(400).json({ error: 'Faltan datos' });
  if (!(await puedeGestionar(req.user, tallerId))) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  const u = (await query("SELECT id, nombre, usuario, rol FROM usuarios WHERE LOWER(usuario)=LOWER($1) AND taller_id=$2 AND estado_registro='pendiente'", [usuario, tallerId])).rows[0];
  if (!u) return res.status(404).json({ error: 'No hay una solicitud pendiente de esa persona' });
  const col = u.rol === 'cliente' ? 'clients' : 'mecanicos';
  const d = (await leerEstado(tallerId)) || {};
  if (aprobar) {
    await query('UPDATE usuarios SET activo=1, estado_registro=NULL WHERE id=$1', [u.id]);
    d[col] = (d[col] || []).map((m) => (String(m.usuario || '').toLowerCase() === usuario.toLowerCase() ? { ...m, activo: true, pendiente: false } : m));
  } else {
    await query('DELETE FROM usuarios WHERE id=$1', [u.id]);
    d[col] = (d[col] || []).filter((m) => String(m.usuario || '').toLowerCase() !== usuario.toLowerCase());
  }
  await guardarEstado(tallerId, d);
  registrar({ req, accion: (aprobar ? 'Aprobó' : 'Rechazó') + (u.rol === 'cliente' ? ' cliente' : ' técnico') + ' por invitación', modulo: 'usuarios', detalle: usuario, taller_id: tallerId });
  if (aprobar) { try { await enviarPushVarios([u.id], '✅ Registro aprobado', 'Ya puedes entrar a TallerOS con tu usuario y contraseña.'); } catch (e) { /* sin push */ } }
  res.json({ ok: true, aprobado: aprobar });
});

// =====================================================================
// PÚBLICO: información, QR y registro
// =====================================================================

// =====================================================================
// CLIENTE: registra SUS vehículos desde la app (no necesita al administrador)
//  - Si la placa no existe en el taller: se crea el vehículo a su nombre.
//  - Si ya está registrado a OTRA persona: se traspasa a este cliente solo si la placa y el
//    VIN/serial coinciden (o, si el vehículo no tenía VIN guardado, marca/modelo/año coinciden) y no tiene una orden abierta.
// =====================================================================
const limpioTxt = (x, n = 60) => String(x == null ? '' : x).trim().replace(/\s+/g, ' ').slice(0, n);
router.post('/mi-vehiculo', auth, async (req, res) => {
  try {
    if (req.user.rol !== 'cliente') return res.status(403).json({ error: 'Esta opción es solo para clientes.' });
    await asegurar();
    const u = (await query('SELECT id, nombre, usuario, taller_id, activo, estado_registro FROM usuarios WHERE id=$1', [req.user.id])).rows[0];
    if (!u || !u.taller_id) return res.status(400).json({ error: 'Tu cuenta no está ligada a un taller.' });
    if (u.estado_registro === 'pendiente') return res.status(403).json({ error: 'Tu registro está pendiente de aprobación del taller. Cuando te aprueben podrás registrar tu vehículo.' });
    const tallerId = Number(u.taller_id);
    const b = req.body || {};
    const marca = limpioTxt(b.marca, 40), modelo = limpioTxt(b.modelo, 60), color = limpioTxt(b.color, 30);
    const anio = limpioTxt(b.anio, 4), plate = limpioTxt(b.plate, 12).toUpperCase(), vin = limpioTxt(b.vin, 25).toUpperCase();
    const tipoVeh = limpioTxt(b.tipoVeh, 30) || 'Automóvil';
    if (!marca) return res.status(400).json({ error: 'Indica la marca.' });
    if (!modelo) return res.status(400).json({ error: 'Indica el modelo.' });
    if (norm(plate).length < 4) return res.status(400).json({ error: 'Escribe la placa del vehículo.' });
    if (!/^\d{4}$/.test(anio) || +anio < 1950 || +anio > new Date().getFullYear() + 1) return res.status(400).json({ error: 'Escribe un año válido (4 cifras).' });
    if (!color) return res.status(400).json({ error: 'Indica el color.' });
    if (vin && norm(vin).length < 5) return res.status(400).json({ error: 'El VIN / serial parece incompleto. Revísalo o déjalo vacío.' });

    const d = (await leerEstado(tallerId)) || {};
    d.clients = d.clients || []; d.vehicles = d.vehicles || [];
    const cli = d.clients.find((c) => c.usuario && String(c.usuario).toLowerCase() === String(u.usuario).toLowerCase()) || d.clients.find((c) => norm(c.n) === norm(u.nombre));
    if (!cli) return res.status(404).json({ error: 'No encontré tu ficha de cliente en el taller. Avisa al taller.' });
    const nombre = cli.n || u.nombre;
    const ahora = Date.now();

    const existente = d.vehicles.find((v) => norm(v.plate) === norm(plate));
    let resultado = 'creado'; let veh;
    if (existente) {
      if (norm(existente.owner) === norm(nombre)) return res.status(409).json({ error: 'Ese vehículo ya está registrado a tu nombre.' });
      // verificación de datos para el traspaso
      let coincide;
      if (existente.vin && norm(existente.vin)) coincide = norm(vin) && norm(vin) === norm(existente.vin);
      else coincide = norm(existente.marca) === norm(marca) && norm(existente.modelo) === norm(modelo) && String(existente.anio) === anio && norm(existente.color) === norm(color);
      if (!coincide) return res.status(403).json({ error: existente.vin ? 'Esa placa ya está registrada en el taller y el VIN / serial no coincide. Revisa los datos de tu tarjeta de propiedad; si todo está correcto, comunícate con el taller.' : 'Esa placa ya está registrada en el taller y los datos (marca, modelo, año y color) no coinciden. Revísalos o comunícate con el taller.' });
      if (existente.recepcion && !existente.cerrada) return res.status(409).json({ error: 'Ese vehículo está en el taller con una orden abierta. El traspaso se podrá hacer cuando termine; avisa al taller.' });
      const anterior = existente.owner;
      d.vehicles = d.vehicles.map((v) => (v === existente ? { ...v, owner: nombre, ownerAt: ahora, traspasoDe: anterior, traspasoEn: new Date().toISOString(), vin: v.vin || vin || '', tipoVeh: v.tipoVeh || tipoVeh } : v));
      veh = d.vehicles.find((v) => v.id === existente.id); resultado = 'traspasado';
    } else {
      if (vin) {
        const otroVin = d.vehicles.find((v) => v.vin && norm(v.vin) === norm(vin));
        if (otroVin) return res.status(409).json({ error: 'Ese VIN / serial ya está registrado en el taller con otra placa. Revisa los datos o comunícate con el taller.' });
      }
      const model = (marca + ' ' + modelo + ' ' + anio).trim();
      veh = { marca, modelo, anio, plate, vin, color, tipoVeh, owner: nombre, activo: true, id: nid(d.vehicles), model, ini: inits(marca + ' ' + modelo), status: 'espera', progress: 0, mech: null, motivo: 'Por definir', cost: 0, recepcion: null, cerrada: false, recepDamages: [], advances: [], registradoPorCliente: true, ownerAt: ahora };
      d.vehicles = [...d.vehicles, veh];
    }
    d.clients = d.clients.map((c) => (c === cli ? { ...c, conVehiculo: true } : c));
    await guardarEstado(tallerId, d);
    try {
      const admins = (await query('SELECT usuario_id FROM taller_admins WHERE taller_id=$1', [tallerId])).rows.map((r) => r.usuario_id);
      await enviarPushVarios(admins, resultado === 'traspasado' ? '🔁 Vehículo traspasado' : '🚗 Vehículo registrado por un cliente',
        resultado === 'traspasado' ? nombre + ' reclamó el vehículo ' + plate + ' (antes a nombre de ' + (veh.traspasoDe || '—') + ').' : nombre + ' registró su ' + marca + ' ' + modelo + ' (' + plate + ').');
    } catch (e) { /* sin push */ }
    registrar({ req, user: req.user, accion: resultado === 'traspasado' ? 'Traspaso de vehículo a cliente' : 'Cliente registró su vehículo', modulo: 'vehiculos', detalle: plate, taller_id: tallerId });
    res.json({ ok: true, resultado, vehiculo: veh });
  } catch (e) { console.error('mi-vehiculo:', e); res.status(500).json({ error: 'No se pudo registrar el vehículo. Inténtalo de nuevo.' }); }
});

router.get('/:token/info', async (req, res) => {
  const inv = await invitacionValida(req.params.token);
  if (!inv) return res.status(404).json({ error: 'Este enlace de invitación no es válido o ya venció. Pide uno nuevo al taller.' });
  res.json({ ok: true, taller: inv.tallerNombre, rol: inv.rol, etiqueta: ETIQ[inv.rol], aprobacion: await exigeAprobacion(Number(inv.taller_id), inv.rol),
    especialidades: inv.rol === 'mecanico' ? await especialidadesTaller(Number(inv.taller_id)) : undefined });
});

router.get('/:token/qr.png', async (req, res) => {
  const inv = await invitacionValida(req.params.token);
  if (!inv) return res.status(404).end();
  const png = await QRCode.toBuffer(urlInvitacion(req, inv.token), { width: 520, margin: 2, errorCorrectionLevel: 'M' });
  res.set('Content-Type', 'image/png'); res.set('Cache-Control', 'no-store'); res.send(png);
});

// Límite sencillo por IP para que nadie llene el taller de cuentas falsas
const INTENTOS = new Map();
function limitado(ip) {
  const ahora = Date.now(); const lista = (INTENTOS.get(ip) || []).filter((t) => ahora - t < 3600 * 1000);
  lista.push(ahora); INTENTOS.set(ip, lista); return lista.length > 25;
}

router.post('/:token/registro', async (req, res) => {
  if (limitado(req.ip || 'x')) return res.status(429).json({ error: 'Demasiados intentos. Espera un rato e inténtalo de nuevo.' });
  const inv = await invitacionValida(req.params.token);
  if (!inv) return res.status(404).json({ error: 'Este enlace de invitación no es válido o ya venció. Pide uno nuevo al taller.' });
  const b = req.body || {};
  const nombre = String(b.nombre || '').trim().replace(/\s+/g, ' ');
  const doc = String(b.doc || '').trim(); const tipoDoc = String(b.tipoDoc || 'Cédula V').trim();
  const correo = String(b.correo || '').trim(); const usuario = String(b.usuario || '').trim(); const password = String(b.password || '');
  const tel = String(b.tel || '').trim(); const dir = String(b.dir || '').trim(); const sp = String(b.sp || '').trim();
  if (nombre.length < 3) return res.status(400).json({ error: 'Escribe tu nombre y apellido completos.' });
  if (norm(doc).length < 4) return res.status(400).json({ error: 'Escribe tu número de documento (cédula).' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return res.status(400).json({ error: 'Escribe un correo válido.' });
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario)) return res.status(400).json({ error: 'El usuario debe tener de 3 a 30 letras o números (sin espacios).' });
  if (password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
  if (inv.rol === 'mecanico' && !sp) return res.status(400).json({ error: 'Indica tu especialidad (o elige "Otros" y escríbela).' });

  const dup = (await query('SELECT usuario, correo FROM usuarios WHERE LOWER(usuario)=LOWER($1) OR LOWER(correo)=LOWER($2)', [usuario, correo])).rows[0];
  if (dup) return res.status(409).json({ error: String(dup.usuario).toLowerCase() === usuario.toLowerCase() ? 'Ese nombre de usuario ya existe. Elige otro.' : 'Ese correo ya tiene una cuenta. Inicia sesión.' });

  const tallerId = Number(inv.taller_id);
  const d = (await leerEstado(tallerId)) || {};
  const col = inv.rol === 'cliente' ? 'clients' : 'mecanicos';
  const lista = d[col] || [];
  const previo = lista.find((x) => norm(x.doc) && norm(x.doc) === norm(doc));   // el admin ya lo había registrado
  if (previo && previo.usuario) return res.status(409).json({ error: 'Ya estás registrado en este taller. Inicia sesión con tu usuario y contraseña.' });

  const pendiente = await exigeAprobacion(tallerId, inv.rol);
  const hash = await hashPassword(password);
  await query('INSERT INTO usuarios (nombre,usuario,correo,password,rol,telefono,documento,taller_id,must_change,activo,estado_registro) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10)',
    [previo ? (previo.n || nombre) : nombre, usuario, correo, hash, inv.rol, tel || null, doc, tallerId, pendiente ? 0 : 1, pendiente ? 'pendiente' : null]);

  const campos = {
    tipoDoc, doc, tel, telNum: String(b.telNum || ''), paisCod: String(b.paisCod || '+58'), paisEt: String(b.paisEt || '🇻🇪 Venezuela +58'),
    correo, usuario, viaInvitacion: true, registradoEn: new Date().toISOString(),
  };
  if (inv.rol === 'cliente') {
    Object.assign(campos, { dir, activo: !pendiente, pendiente });
    d.clients = previo ? lista.map((x) => (x === previo ? { ...x, ...campos, n: x.n || nombre } : x))
      : [...lista, { ...campos, id: nid(lista), n: nombre, ini: inits(nombre), gas: 0 }];
  } else {
    // si eligió "Otros" y escribió su especialidad, se agrega al catálogo del taller (el administrador la ve y la puede editar)
    d.config = d.config || {};
    d.config.especialidades = unicos([...ESPECIALIDADES_BASE, ...(d.config.especialidades || []), sp]);
    Object.assign(campos, { sp, activo: !pendiente, pendiente, notificarCliente: false });
    d.mecanicos = previo ? lista.map((x) => (x === previo ? { ...x, ...campos, n: x.n || nombre } : x))
      : [...lista, { ...campos, id: nid(lista), n: nombre, ini: inits(nombre), c: '#2563EB', rat: 5, base: 0 }];
  }
  await guardarEstado(tallerId, d);
  await query('UPDATE invitaciones SET usos = usos + 1 WHERE token=$1', [inv.token]);

  try {
    const admins = (await query('SELECT usuario_id FROM taller_admins WHERE taller_id=$1', [tallerId])).rows.map((r) => r.usuario_id);
    const esTec = inv.rol === 'mecanico';
    await enviarPushVarios(admins, pendiente ? (esTec ? '🧰 Técnico por aprobar' : '👤 Cliente por aprobar') : (esTec ? '🧰 Nuevo técnico registrado' : '👤 Nuevo cliente registrado'),
      pendiente ? nombre + ' se registró como ' + (esTec ? 'técnico' : 'cliente') + ' y espera tu aprobación.' : nombre + ' se registró como ' + (esTec ? 'técnico' : 'cliente') + ' por tu enlace.');
  } catch (e) { /* sin push */ }
  registrar({ req, user: { id: 0, nombre, rol: inv.rol }, accion: 'Registro por invitación (' + ETIQ[inv.rol] + ')', modulo: 'usuarios', detalle: usuario, taller_id: tallerId });
  res.json({ ok: true, pendiente, rol: inv.rol, taller: inv.tallerNombre });
});

// =====================================================================
// PÁGINA PÚBLICA /unirse/:token  (lo que se abre desde el enlace o el QR)
// =====================================================================
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ESTILOS = `<meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#16191d;color:#fff;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
    .c{background:#fff;color:#16191d;border-radius:22px;max-width:430px;width:100%;padding:26px 22px;text-align:center}
    h1{font-size:21px;margin:6px 0 4px}p{color:#5b6573;font-size:14.5px;line-height:1.5;margin:8px 0}
    .b{display:block;border-radius:14px;padding:15px;font-weight:800;font-size:16px;text-decoration:none;margin-top:12px}
    .p{background:#F5B700;color:#16191d}.s{background:#eef1f5;color:#16191d}
    .k{font-size:30px;font-weight:900;letter-spacing:5px;background:#f3f4f6;border-radius:12px;padding:10px;margin:8px 0}
    .l{font-size:44px}small{color:#8a94a3;font-size:12px;display:block;margin-top:14px}</style>`;
// Enlace GENERAL de descarga de la app (sin taller ni rol): /descargar  y su QR /descargar/qr.png
const descargar = express.Router();
descargar.get('/', (req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8'); res.set('Cache-Control', 'no-store');
  const play = `https://play.google.com/store/apps/details?id=${PLAY_ID}`;
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Descarga TallerOS</title>${ESTILOS}</head><body><div class="c">
    <div class="l">🔧</div><h1>TallerOS</h1>
    <p>La app para gestionar tu taller mecánico o seguir el avance de tu vehículo: recepción con fotos, avances, cotizaciones y más.</p>
    <a class="b p" href="${esc(play)}">⬇️ Descargar en Google Play</a>
    <small>Disponible para Android. Si te invitaron a un taller, usa el enlace de invitación que te enviaron para registrarte en él.</small>
  </div></body></html>`);
});
descargar.get('/qr.png', async (req, res) => {
  const png = await QRCode.toBuffer(baseUrl(req) + '/descargar', { width: 520, margin: 2, errorCorrectionLevel: 'M' });
  res.set('Content-Type', 'image/png'); res.set('Cache-Control', 'public, max-age=3600'); res.send(png);
});

landing.get('/:token', async (req, res) => {
  const inv = await invitacionValida(req.params.token).catch(() => null);
  const estilos = ESTILOS;
  res.set('Content-Type', 'text/html; charset=utf-8'); res.set('Cache-Control', 'no-store');
  if (!inv) {
    return res.status(404).send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Invitación no válida</title>${estilos}</head><body><div class="c"><div class="l">⚠️</div><h1>Invitación no válida</h1><p>Este enlace ya venció o fue desactivado. Pídele al taller que te envíe uno nuevo.</p></div></body></html>`);
  }
  const quien = inv.rol === 'cliente' ? 'cliente' : 'técnico';
  const aprobacion = await exigeAprobacion(Number(inv.taller_id), inv.rol).catch(() => inv.rol === 'mecanico');
  const intent = `intent://unirse/${inv.token}#Intent;scheme=talleros;package=${PLAY_ID};end`;
  const intentPrueba = `intent://unirse/${inv.token}#Intent;scheme=talleros-prueba;package=${PLAY_ID}.prueba;end`;
  res.send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Únete a ${esc(inv.tallerNombre)} en TallerOS</title>${estilos}</head><body><div class="c">
    <div class="l">🔧</div>
    <h1>${esc(inv.tallerNombre)}</h1>
    <p>Te invitan a registrarte como <b>${quien}</b> en TallerOS${aprobacion ? '. El taller deberá aprobar tu registro antes de que puedas entrar.' : '.'}</p>
    <a class="b p" href="${esc(urlPlay(inv.token))}">⬇️ 1. Instalar TallerOS (Google Play)</a>
    <a class="b s" href="${esc(intent)}">📲 2. Ya la tengo instalada: abrir y registrarme</a>
    <a class="b s" style="font-size:13px;padding:10px;background:#f7f7f9;color:#5b6573" href="${esc(intentPrueba)}">🧪 Tengo la versión "TallerOS Prueba": abrirla</a>
    <p style="margin-top:18px">Si la app te pide un código de invitación, escribe:</p>
    <div class="k">${esc(inv.token)}</div>
    <small>TallerOS está disponible para Android. Este enlace vence el ${new Date(inv.expira_en).toLocaleDateString('es-VE')}.</small>
  </div></body></html>`);
});

module.exports = { router, landing, descargar, asegurar };
