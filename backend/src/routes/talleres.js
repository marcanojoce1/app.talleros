// Rutas: /api/talleres — gestión multi-taller (Super Admin) y acceso de administradores.
const express = require('express');
const { query } = require('../db');
const { auth, requireRole, hashPassword } = require('../auth');
const { MODULOS, ACCIONES, resolverPerms } = require('../permisos');
const { registrar } = require('../audit');

const router = express.Router();

// Cuando un administrador se marca como "Administrador y Técnico", también debe
// aparecer en el módulo Técnicos del taller (para poder asignársele órdenes) — usa la
// misma cuenta/clave del administrador, no crea un usuario aparte.

// Ficha de técnico para un administrador marcado "Administrador y Técnico": misma forma que
// los técnicos normales (sp, ini, c, base, rat, doc, tel…) para que la tarjeta no salga con undefined/NaN.
function datosTecnicoAdmin(nombre, extra) {
  const ini = String(nombre || '?').trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '').toUpperCase()).join('') || '?';
  const tel = String(extra.telefono || '').trim();
  const m = tel.match(/^(\+\d{1,4})\s*(.*)$/);
  return {
    n: nombre, ini, c: '#F5B700', sp: 'Administrador y Técnico', base: 0, rat: 5, activo: true, esAdmin: true,
    doc: extra.documento || '', tel,
    paisCod: m ? m[1] : '+58', telNum: m ? m[2] : tel,
    usuario: extra.usuario || '',
  };
}
async function sincronizarComoTecnico(tallerId, nombre, esMech, extra = {}) {
  console.log(`[dual-role] sincronizando taller=${tallerId} nombre="${nombre}" esMech=${esMech}`);
  const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
  let data = {}; if (st && st.data) { try { data = typeof st.data === 'string' ? JSON.parse(st.data) : st.data; } catch (e) { data = {}; } }
  data.mecanicos = data.mecanicos || [];
  const idx = data.mecanicos.findIndex(m => m.n === nombre);
  console.log(`[dual-role] mecanicos actuales antes: ${data.mecanicos.map(m => m.n).join(', ') || '(vacío)'} — encontrado en idx=${idx}`);
  if (esMech) {
    if (idx === -1) {
      const nid = Math.max(0, ...data.mecanicos.map(m => m.id || 0)) + 1;
      data.mecanicos.push({ id: nid, ...datosTecnicoAdmin(nombre, extra) });
      console.log(`[dual-role] agregado nuevo tecnico id=${nid} nombre="${nombre}"`);
    } else {
      const prev = data.mecanicos[idx];
      const nuevo = datosTecnicoAdmin(nombre, extra);
      // conserva lo que el administrador ya haya editado (especialidad, avatar, etc.) y completa lo que falte
      data.mecanicos[idx] = { ...nuevo, ...prev, activo: true, esAdmin: true,
        sp: prev.sp || nuevo.sp, ini: prev.ini || nuevo.ini, c: prev.c || nuevo.c, base: prev.base || 0, rat: prev.rat || 5,
        doc: nuevo.doc || prev.doc || '', tel: nuevo.tel || prev.tel || '', paisCod: nuevo.paisCod || prev.paisCod, telNum: nuevo.telNum || prev.telNum,
        usuario: nuevo.usuario || prev.usuario || '' };
      console.log(`[dual-role] tecnico ya existia, marcado activo/esAdmin`);
    }
  } else if (idx !== -1 && data.mecanicos[idx].esAdmin) {
    data.mecanicos.splice(idx, 1);
    console.log(`[dual-role] removido de tecnicos (se desmarco el checkbox)`);
  }
  await query(
    `INSERT INTO app_state (taller_id, data, updated_at) VALUES ($1,$2,CURRENT_TIMESTAMP)
     ON CONFLICT (taller_id) DO UPDATE SET data=$2, updated_at=CURRENT_TIMESTAMP`,
    [tallerId, JSON.stringify(data)]);
  console.log(`[dual-role] guardado. mecanicos ahora: ${data.mecanicos.map(m => m.n).join(', ')}`);
}
router.use(auth); // todas requieren sesión

// Lista de talleres según el rol: superadmin ve todos; admin ve los suyos.
router.get('/', async (req, res) => {
  if (req.user.rol === 'superadmin') {
    const { rows } = await query('SELECT * FROM talleres ORDER BY nombre');
    return res.json(rows);
  }
  if (req.user.rol === 'administrador') {
    const { rows } = await query(
      `SELECT t.* FROM talleres t JOIN taller_admins ta ON ta.taller_id=t.id
       WHERE ta.usuario_id=$1 ORDER BY t.nombre`, [req.user.id]);
    return res.json(rows);
  }
  res.json([]);
});

// Crear taller (solo superadmin)
router.post('/', requireRole('superadmin'), async (req, res) => {
  const { nombre, rif, direccion, telefono, logo, rubro, condiciones, pie, logoTam } = req.body;
  if (!nombre || !nombre.trim()) return res.status(400).json({ error: 'El nombre del taller es obligatorio' });
  const { rows } = await query(
    'INSERT INTO talleres (nombre, rif, direccion, telefono, logo, rubro, condiciones, pie, logo_tam) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
    [nombre.trim(), rif || null, direccion || null, telefono || null, logo || null, rubro || null, condiciones || null, pie || null, logoTam || 100]);
  registrar({ req, accion: 'Creó taller', modulo: 'talleres', detalle: rows[0].nombre, taller_id: rows[0].id });
  res.status(201).json(rows[0]);
});

// Editar taller — el Super Administrador puede editar todo; el administrador dueño del
// taller puede editar sus propios datos (logo, contacto, condiciones), pero no el nombre
// ni activar/inactivar, que quedan solo para el Super Administrador.
// Eliminar un taller por completo (solo Super Administrador) — borra sus datos
// (clientes, vehículos, órdenes, todo lo que vive en app_state), los técnicos y
// clientes asociados directamente, y desvincula/limpia a sus administradores.
// Pensado sobre todo para limpiar talleres de demo o de prueba. Es irreversible.
router.delete('/:id', requireRole('superadmin'), async (req, res) => {
  const id = req.params.id;
  const t = (await query('SELECT nombre FROM talleres WHERE id=$1', [id])).rows[0];
  if (!t) return res.status(404).json({ error: 'Taller no encontrado' });

  await query('DELETE FROM app_state WHERE taller_id=$1', [id]);
  // Técnicos y clientes creados directamente dentro de este taller
  await query("DELETE FROM usuarios WHERE taller_id=$1 AND rol IN ('mecanico','cliente')", [id]);
  // Administradores: se desvinculan de este taller; si con eso se quedan sin
  // ningún taller, se elimina la cuenta por completo (evita huérfanos de demo).
  const adminIds = (await query('SELECT usuario_id FROM taller_admins WHERE taller_id=$1', [id])).rows.map(r => r.usuario_id);
  await query('DELETE FROM taller_admins WHERE taller_id=$1', [id]);
  for (const uid of adminIds) {
    const quedan = (await query('SELECT 1 FROM taller_admins WHERE usuario_id=$1', [uid])).rows[0];
    if (!quedan) await query('DELETE FROM usuarios WHERE id=$1', [uid]);
  }
  await query('DELETE FROM talleres WHERE id=$1', [id]);
  registrar({ req, accion: 'Eliminó taller', modulo: 'talleres', detalle: t.nombre });
  res.json({ ok: true });
});

router.put('/:id', async (req, res) => {
  const esSuper = req.user.rol === 'superadmin';
  if (!esSuper) {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [req.params.id, req.user.id])).rows[0];
    if (req.user.rol !== 'administrador' || !own) return res.status(403).json({ error: 'No autorizado para esta acción' });
  }
  const { rif, direccion, telefono, logo, rubro, condiciones, pie, logoTam } = req.body;
  const nombre = esSuper ? req.body.nombre : null;
  const activo = esSuper ? req.body.activo : null;
  const motivo_inactivo = esSuper ? req.body.motivo_inactivo : null;
  const { rows } = await query(
    `UPDATE talleres SET nombre=COALESCE($2,nombre), rif=COALESCE($3,rif),
       direccion=COALESCE($4,direccion), telefono=COALESCE($5,telefono),
       activo=COALESCE($6,activo), motivo_inactivo=$7, logo=COALESCE($8,logo),
       rubro=COALESCE($9,rubro), condiciones=COALESCE($10,condiciones), pie=COALESCE($11,pie),
       logo_tam=COALESCE($12,logo_tam) WHERE id=$1 RETURNING *`,
    [req.params.id, nombre, rif, direccion, telefono,
     activo == null ? null : (activo ? 1 : 0),
     activo === false || activo === 0 ? (motivo_inactivo || 'Taller desactivado') : null,
     logo || null, rubro || null, condiciones || null, pie || null, logoTam || null]);
  if (!rows[0]) return res.status(404).json({ error: 'Taller no encontrado' });
  res.json(rows[0]);
});

// Lista de TODOS los administradores con los talleres que tiene cada uno (superadmin)
router.get('/admins/all', requireRole('superadmin'), async (req, res) => {
  const us = (await query("SELECT id,nombre,usuario,correo,telefono,documento,activo,es_mech,notificar_automatico FROM usuarios WHERE rol='administrador' ORDER BY nombre")).rows;
  const rels = (await query('SELECT taller_id, usuario_id FROM taller_admins')).rows;
  const talleres = (await query('SELECT id, nombre, demo_expira FROM talleres')).rows;
  res.json(us.map(u => {
    const tIds = rels.filter(r => r.usuario_id === u.id).map(r => r.taller_id);
    const tallerObjs = tIds.map(id => talleres.find(t => t.id === id)).filter(Boolean);
    const esDemo = tallerObjs.some(t => t.demo_expira);
    return { ...u, talleres: tIds, talleresNombres: tallerObjs.map(t => t.nombre), esDemo, demoExpira: (tallerObjs.find(t => t.demo_expira) || {}).demo_expira || null, esMech: !!u.es_mech, notificarAutomatico: !!u.notificar_automatico };
  }));
});

// Reemplazar los talleres de un administrador (marcar/desmarcar)
router.put('/admins/:uid/talleres', requireRole('superadmin'), async (req, res) => {
  const uid = Number(req.params.uid);
  const talleres = Array.isArray(req.body.talleres) ? req.body.talleres : [];
  await query('DELETE FROM taller_admins WHERE usuario_id=$1', [uid]);
  for (const tid of talleres) {
    const t = (await query('SELECT id FROM talleres WHERE id=$1', [tid])).rows[0];
    if (t) await query('INSERT INTO taller_admins (taller_id, usuario_id) VALUES ($1,$2)', [tid, uid]);
  }
  res.json({ ok: true, talleres: talleres.length });
});

// Administradores de un taller (superadmin, o admin dueño del taller)
router.get('/:id/admins', async (req, res) => {
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [req.params.id, req.user.id])).rows[0];
    if (req.user.rol !== 'administrador' || !own) return res.status(403).json({ error: 'Sin permiso para este taller' });
  }
  const { rows } = await query(
    `SELECT u.id,u.nombre,u.usuario,u.correo,u.telefono,u.documento,u.activo,u.es_mech AS "esMech",u.notificar_automatico AS "notificarAutomatico" FROM usuarios u
     JOIN taller_admins ta ON ta.usuario_id=u.id
     WHERE ta.taller_id=$1 ORDER BY u.nombre`, [req.params.id]);
  res.json(rows);
});

// Crear un administrador NUEVO y asignarlo al taller, o asignar uno existente.
// Lo puede hacer el superadmin, o un administrador que YA pertenece a ese taller.
router.post('/:id/admins', async (req, res) => {
  const tallerId = Number(req.params.id);
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [tallerId, req.user.id])).rows[0];
    if (req.user.rol !== 'administrador' || !own) return res.status(403).json({ error: 'Sin permiso para este taller' });
  }
  const taller = (await query('SELECT id FROM talleres WHERE id=$1', [tallerId])).rows[0];
  if (!taller) return res.status(404).json({ error: 'Taller no encontrado' });

  let usuarioId = req.body.usuario_id;

  if (!usuarioId) {
    const { nombre, usuario, correo, telefono, documento, password, esMech, notificarAutomatico } = req.body;
    if (!nombre || !usuario || !correo || !password)
      return res.status(400).json({ error: 'Faltan datos del administrador (nombre, usuario, correo, contraseña)' });
    // VALIDACIÓN DE DUPLICADOS
    const dup = (await query('SELECT id, usuario, correo FROM usuarios WHERE LOWER(usuario)=LOWER($1) OR LOWER(correo)=LOWER($2)', [usuario, correo])).rows[0];
    if (dup) {
      if (dup.usuario === usuario) return res.status(409).json({ error: 'Ya existe un usuario con ese nombre de usuario' });
      return res.status(409).json({ error: 'Ya existe un usuario con ese correo' });
    }
    const hash = await hashPassword(password);
    const ins = await query(
      'INSERT INTO usuarios (nombre,usuario,correo,telefono,documento,password,rol,es_mech,notificar_automatico) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [nombre, usuario, correo, telefono || null, documento || null, hash, 'administrador', esMech ? 1 : 0, notificarAutomatico ? 1 : 0]);
    usuarioId = ins.rows[0].id;
  } else {
    const u = (await query('SELECT id FROM usuarios WHERE id=$1', [usuarioId])).rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  // Asignar (sin duplicar la relación)
  const yaAsignado = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [tallerId, usuarioId])).rows[0];
  if (yaAsignado) return res.status(409).json({ error: 'Ese administrador ya está asignado a este taller' });
  await query('INSERT INTO taller_admins (taller_id, usuario_id) VALUES ($1,$2)', [tallerId, usuarioId]);
  try {
    const u2 = (await query('SELECT nombre, es_mech, telefono, documento, usuario FROM usuarios WHERE id=$1', [usuarioId])).rows[0];
    if (u2) await sincronizarComoTecnico(tallerId, u2.nombre, !!u2.es_mech, u2);
  } catch (e) { console.error('[dual-role] no se pudo sincronizar con Técnicos:', e.message); }
  res.status(201).json({ ok: true, usuario_id: usuarioId });
});

// Quitar un admin de un taller
router.delete('/:id/admins/:uid', requireRole('superadmin'), async (req, res) => {
  await query('DELETE FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [req.params.id, req.params.uid]);
  res.json({ ok: true });
});

// Crear un administrador NUEVO y asignarlo a VARIOS talleres a la vez.
// Body: { nombre, usuario, correo, password, talleres:[id,...] }
router.post('/admin', requireRole('superadmin'), async (req, res) => {
  const { nombre, usuario, correo, password, talleres } = req.body;
  if (!nombre || !usuario || !correo || !password)
    return res.status(400).json({ error: 'Faltan datos (nombre, usuario, correo, contraseña)' });
  if (!Array.isArray(talleres) || !talleres.length)
    return res.status(400).json({ error: 'Selecciona al menos un taller' });
  const dup = (await query('SELECT id, usuario, correo FROM usuarios WHERE LOWER(usuario)=LOWER($1) OR LOWER(correo)=LOWER($2)', [usuario, correo])).rows[0];
  if (dup) {
    if (dup.usuario === usuario) return res.status(409).json({ error: 'Ya existe un usuario con ese nombre de usuario' });
    return res.status(409).json({ error: 'Ya existe un usuario con ese correo' });
  }
  const hash = await hashPassword(password);
  const ins = await query(
    'INSERT INTO usuarios (nombre,usuario,correo,password,rol) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [nombre, usuario, correo, hash, 'administrador']);
  const uid = ins.rows[0].id;
  for (const tid of talleres) {
    const t = (await query('SELECT id FROM talleres WHERE id=$1', [tid])).rows[0];
    if (t) await query('INSERT INTO taller_admins (taller_id, usuario_id) VALUES ($1,$2)', [tid, uid]);
  }
  res.status(201).json({ ok: true, usuario_id: uid, asignados: talleres.length });
});

// ===== Gestión global de usuarios (solo Super Admin) =====
router.get('/users/all', requireRole('superadmin'), async (req, res) => {
  const { rows } = await query("SELECT id,nombre,usuario,correo,rol,activo,permisos FROM usuarios ORDER BY rol, nombre");
  res.json(rows.map((u) => ({ ...u, permisos: resolverPerms(u.rol, u.permisos) })));
});
// Actualizar permisos por módulo de un usuario (superadmin, o admin dueño del taller del usuario)
router.put('/users/:uid/permisos', async (req, res) => {
  const uid = Number(req.params.uid);
  const u = (await query('SELECT id, rol, taller_id FROM usuarios WHERE id=$1', [uid])).rows[0];
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (req.user.rol !== 'superadmin') {
    if (!u.taller_id) return res.status(403).json({ error: 'Sin permiso' });
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [u.taller_id, req.user.id])).rows[0];
    if (!own) return res.status(403).json({ error: 'Sin permiso sobre este usuario' });
  }
  const permisos = req.body.permisos || {};
  await query('UPDATE usuarios SET permisos=$2 WHERE id=$1', [uid, JSON.stringify(permisos)]);
  registrar({ req, accion: 'Cambió permisos', modulo: 'usuarios', detalle: 'usuario #' + uid, taller_id: u.taller_id });
  res.json({ ok: true, permisos: resolverPerms(u.rol, JSON.stringify(permisos)) });
});

// GET /auditoria — historial de acciones (superadmin: todo; admin: sus talleres y sus propias acciones)
router.get('/auditoria', async (req, res) => {
  if (req.user.rol === 'superadmin') {
    const { rows } = await query('SELECT * FROM auditoria ORDER BY id DESC LIMIT 200');
    return res.json(rows);
  }
  const ts = (await query('SELECT taller_id FROM taller_admins WHERE usuario_id=$1', [req.user.id])).rows.map((r) => r.taller_id);
  if (!ts.length) { const { rows } = await query('SELECT * FROM auditoria WHERE usuario_id=$1 ORDER BY id DESC LIMIT 200', [req.user.id]); return res.json(rows); }
  const ph = ts.map((_, i) => '$' + (i + 1)).join(',');
  const { rows } = await query('SELECT * FROM auditoria WHERE taller_id IN (' + ph + ') OR usuario_id=$' + (ts.length + 1) + ' ORDER BY id DESC LIMIT 200', [...ts, req.user.id]);
  res.json(rows);
});
router.post('/users/new', requireRole('superadmin'), async (req, res) => {
  const { nombre, usuario, correo, password, rol } = req.body;
  if (!nombre || !usuario || !correo || !password || !rol)
    return res.status(400).json({ error: 'Faltan datos (nombre, usuario, correo, contraseña, rol)' });
  if (!['superadmin', 'administrador', 'mecanico', 'cliente'].includes(rol))
    return res.status(400).json({ error: 'Rol no válido' });
  const dup = (await query('SELECT usuario,correo FROM usuarios WHERE LOWER(usuario)=LOWER($1) OR LOWER(correo)=LOWER($2)', [usuario, correo])).rows[0];
  if (dup) return res.status(409).json({ error: dup.usuario === usuario ? 'Ya existe ese nombre de usuario' : 'Ya existe ese correo' });
  const hash = await hashPassword(password);
  const ins = await query('INSERT INTO usuarios (nombre,usuario,correo,password,rol) VALUES ($1,$2,$3,$4,$5) RETURNING id', [nombre, usuario, correo, hash, rol]);
  registrar({ req, accion: 'Creó usuario', modulo: 'usuarios', detalle: usuario + ' (' + rol + ')' });
  res.status(201).json({ ok: true, id: ins.rows[0].id });
});
router.put('/users/:uid/estado', requireRole('superadmin'), async (req, res) => {
  await query('UPDATE usuarios SET activo=$2 WHERE id=$1', [req.params.uid, req.body.activo ? 1 : 0]);
  res.json({ ok: true });
});
// Editar datos de un usuario (superadmin). password opcional.
router.put('/users/:uid', requireRole('superadmin'), async (req, res) => {
  const { nombre, correo, rol, password } = req.body;
  if (rol && !['superadmin', 'administrador', 'mecanico', 'cliente'].includes(rol))
    return res.status(400).json({ error: 'Rol no válido' });
  if (correo) {
    const dup = (await query('SELECT id FROM usuarios WHERE LOWER(correo)=LOWER($1) AND id<>$2', [correo, req.params.uid])).rows[0];
    if (dup) return res.status(409).json({ error: 'Ya existe otro usuario con ese correo' });
  }
  await query(
    'UPDATE usuarios SET nombre=COALESCE($2,nombre), correo=COALESCE($3,correo), rol=COALESCE($4,rol) WHERE id=$1',
    [req.params.uid, nombre || null, correo || null, rol || null]);
  if (password) await query('UPDATE usuarios SET password=$2, must_change=1 WHERE id=$1', [req.params.uid, await hashPassword(password)]);
  res.json({ ok: true });
});
// Editar datos de un admin de un taller (superadmin o admin dueño)
router.put('/:id/admins/:uid', async (req, res) => {
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [req.params.id, req.user.id])).rows[0];
    if (req.user.rol !== 'administrador' || !own) return res.status(403).json({ error: 'Sin permiso' });
  }
  const { nombre, usuario, correo, telefono, documento, password, esMech, notificarAutomatico } = req.body;
  if (correo) {
    const dup = (await query('SELECT id FROM usuarios WHERE LOWER(correo)=LOWER($1) AND id<>$2', [correo, req.params.uid])).rows[0];
    if (dup) return res.status(409).json({ error: 'Ya existe otro usuario con ese correo' });
  }
  if (usuario) {
    const dup = (await query('SELECT id FROM usuarios WHERE LOWER(usuario)=LOWER($1) AND id<>$2', [usuario, req.params.uid])).rows[0];
    if (dup) return res.status(409).json({ error: 'Ya existe otro usuario con ese nombre de usuario' });
  }
  await query('UPDATE usuarios SET nombre=COALESCE($2,nombre), usuario=COALESCE($3,usuario), correo=COALESCE($4,correo), telefono=COALESCE($5,telefono), documento=COALESCE($6,documento), es_mech=$7, notificar_automatico=$8 WHERE id=$1',
    [req.params.uid, nombre || null, usuario || null, correo || null, telefono || null, documento || null, esMech ? 1 : 0, notificarAutomatico ? 1 : 0]);
  if (password) await query('UPDATE usuarios SET password=$2, must_change=1 WHERE id=$1', [req.params.uid, await hashPassword(password)]);
  try {
    const u2 = (await query('SELECT nombre, es_mech, telefono, documento, usuario FROM usuarios WHERE id=$1', [req.params.uid])).rows[0];
    if (u2) await sincronizarComoTecnico(req.params.id, u2.nombre, !!u2.es_mech, u2);
  } catch (e) { console.error('[dual-role] no se pudo sincronizar con Técnicos:', e.message); }
  res.json({ ok: true });
});

// Activar/inactivar un usuario admin de un taller (superadmin o admin dueño del taller)
router.put('/:id/admins/:uid/estado', async (req, res) => {
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [req.params.id, req.user.id])).rows[0];
    if (req.user.rol !== 'administrador' || !own) return res.status(403).json({ error: 'Sin permiso' });
  }
  await query('UPDATE usuarios SET activo=$2 WHERE id=$1', [req.params.uid, req.body.activo ? 1 : 0]);
  res.json({ ok: true });
});

// Eliminar por completo la cuenta de un administrador (solo Super Admin).
// Distinto de quitar-de-un-taller: esto borra el usuario del sistema entero.
router.delete('/users/:uid', requireRole('superadmin'), async (req, res) => {
  const u = (await query('SELECT rol FROM usuarios WHERE id=$1', [req.params.uid])).rows[0];
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (u.rol === 'superadmin') return res.status(400).json({ error: 'No se puede eliminar una cuenta de Super Administrador desde aquí.' });
  await query('DELETE FROM taller_admins WHERE usuario_id=$1', [req.params.uid]);
  await query('DELETE FROM usuarios WHERE id=$1', [req.params.uid]);
  res.json({ ok: true });
});

// ===== Facturas de TODOS los talleres (solo Super Admin) =====
router.get('/facturas/all', requireRole('superadmin'), async (req, res) => {
  const talleres = (await query('SELECT id,nombre FROM talleres')).rows;
  const out = [];
  for (const t of talleres) {
    const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [t.id])).rows[0];
    if (!st) continue;
    let data = {};
    try { data = typeof st.data === 'string' ? JSON.parse(st.data) : (st.data || {}); } catch (e) {}
    (data.facturas || []).forEach(f => out.push({ ...f, taller_id: t.id, taller_nombre: t.nombre }));
  }
  out.sort((a, b) => (b.id || 0) - (a.id || 0));
  res.json({ facturas: out, pendientes: out.filter(f => f.estado !== 'pagada').length });
});

// POST /:id/cuenta — crea la cuenta de acceso de un cliente o mecánico ligada al taller
router.post('/:id/cuenta', async (req, res) => {
  const tallerId = Number(req.params.id);
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [tallerId, req.user.id])).rows[0];
    if (!own) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  }
  const { nombre, usuario, correo, password, rol, telefono } = req.body;
  if (!nombre || !usuario || !correo || !password || !rol) return res.status(400).json({ error: 'Faltan datos (nombre, usuario, correo, contraseña, rol)' });
  if (!['cliente', 'mecanico'].includes(rol)) return res.status(400).json({ error: 'Rol inválido' });
  if (String(password).length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  const dup = (await query('SELECT usuario, correo FROM usuarios WHERE LOWER(usuario)=LOWER($1) OR LOWER(correo)=LOWER($2)', [usuario, correo])).rows[0];
  if (dup) {
    if (dup.usuario === usuario) return res.status(409).json({ error: 'Ese nombre de usuario ya existe' });
    return res.status(409).json({ error: 'Ese correo ya existe' });
  }
  const hash = await hashPassword(password);
  const ins = await query(
    'INSERT INTO usuarios (nombre,usuario,correo,password,rol,telefono,taller_id,must_change) VALUES ($1,$2,$3,$4,$5,$6,$7,1) RETURNING id',
    [nombre, usuario, correo, hash, rol, telefono || null, tallerId]);
  registrar({ req, accion: 'Creó cuenta ' + rol, modulo: 'usuarios', detalle: usuario, taller_id: tallerId });
  res.json({ ok: true, id: ins.rows[0].id });
});

// PUT /:id/cuenta — crea o actualiza las credenciales de un cliente/mecánico existente
router.put('/:id/cuenta', async (req, res) => {
  const tallerId = Number(req.params.id);
  if (req.user.rol !== 'superadmin') {
    const own = (await query('SELECT 1 FROM taller_admins WHERE taller_id=$1 AND usuario_id=$2', [tallerId, req.user.id])).rows[0];
    if (!own) return res.status(403).json({ error: 'Sin permiso sobre este taller' });
  }
  const { nombre, usuario, correo, password, rol, telefono, usuarioAnterior } = req.body;
  if (!usuario || !rol) return res.status(400).json({ error: 'Faltan datos' });
  if (!['cliente', 'mecanico'].includes(rol)) return res.status(400).json({ error: 'Rol inválido' });

  // Busca la cuenta por el usuario anterior (si cambió) o por el actual
  const buscar = usuarioAnterior || usuario;
  const existente = (await query('SELECT id FROM usuarios WHERE LOWER(usuario)=LOWER($1) AND taller_id=$2', [buscar, tallerId])).rows[0];

  // Verifica que el nuevo nombre de usuario no lo tenga otra persona
  const choque = (await query('SELECT id FROM usuarios WHERE LOWER(usuario)=LOWER($1)', [usuario])).rows[0];
  if (choque && (!existente || choque.id !== existente.id)) return res.status(409).json({ error: 'Ese nombre de usuario ya existe' });

  if (!existente) {
    // No tenía cuenta: la crea (requiere contraseña)
    if (!password) return res.status(400).json({ error: 'Indica una contraseña para crear el acceso' });
    if (String(password).length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    if (!correo) return res.status(400).json({ error: 'Indica el correo' });
    const hash = await hashPassword(password);
    const ins = await query('INSERT INTO usuarios (nombre,usuario,correo,password,rol,telefono,taller_id,must_change) VALUES ($1,$2,$3,$4,$5,$6,$7,1) RETURNING id',
      [nombre, usuario, correo, hash, rol, telefono || null, tallerId]);
    registrar({ req, accion: 'Creó cuenta ' + rol, modulo: 'usuarios', detalle: usuario, taller_id: tallerId });
    return res.json({ ok: true, id: ins.rows[0].id, creado: true });
  }

  // Actualiza los datos; la contraseña solo si se indicó una nueva.
  // Si no mandan correo (cadena vacía), se conserva el que ya tenía — antes un correo
  // vacío borraba el correo guardado porque COALESCE solo cubre NULL, no ''.
  const correoFinal = correo ? correo : null;
  if (password) {
    if (String(password).length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    const hash = await hashPassword(password);
    await query('UPDATE usuarios SET nombre=$2, usuario=$3, correo=COALESCE($4,correo), telefono=$5, password=$6, must_change=1 WHERE id=$1',
      [existente.id, nombre, usuario, correoFinal, telefono || null, hash]);
  } else {
    await query('UPDATE usuarios SET nombre=$2, usuario=$3, correo=COALESCE($4,correo), telefono=$5 WHERE id=$1',
      [existente.id, nombre, usuario, correoFinal, telefono || null]);
  }
  registrar({ req, accion: 'Actualizó cuenta ' + rol, modulo: 'usuarios', detalle: usuario, taller_id: tallerId });
  res.json({ ok: true, id: existente.id, actualizado: true });
});

// Lista de solicitudes de demo (solo superadmin) — con los datos del taller, su
// administrador (nombre/correo/teléfono), y si sigue vigente o ya venció.
router.get('/demos', requireRole('superadmin'), async (req, res) => {
  // Quita demos "huérfanas" (intentos fallidos que dejaron un taller sin administrador)
  try { await query('DELETE FROM talleres WHERE demo_expira IS NOT NULL AND id NOT IN (SELECT taller_id FROM taller_admins)'); } catch (e) { /* nada */ }
  const { rows } = await query(
    `SELECT t.id, t.nombre, t.demo_expira, t.demo_pais, t.demo_volumen, t.demo_interes, t.creado_en,
            u.nombre AS admin_nombre, u.correo AS admin_correo, u.telefono AS admin_telefono, u.usuario AS admin_usuario
     FROM talleres t
     JOIN taller_admins ta ON ta.taller_id = t.id
     JOIN usuarios u ON u.id = ta.usuario_id
     WHERE t.demo_expira IS NOT NULL
     ORDER BY t.id DESC`
  );
  res.json(rows);
});


// POST /api/talleres/probar-correo — el superadmin prueba el envío de correo y ve el error exacto (si lo hay)
router.post('/probar-correo', requireRole('superadmin'), async (req, res) => {
  const { sendEmail } = require('../services/email');
  const destino = ((req.body && req.body.to) || 'soporte@mjservices.app').trim();
  const proveedor = process.env.RESEND_API_KEY ? 'Resend' : (process.env.SMTP_HOST ? 'SMTP' : 'NINGUNO (modo consola: no se envía nada)');
  const remitente = process.env.MAIL_FROM || (process.env.RESEND_API_KEY ? 'TallerOS <onboarding@resend.dev> (por defecto: solo envía al dueño de la cuenta de Resend)' : '(no definido)');
  try {
    const r = await sendEmail(destino, 'Prueba de correo — TallerOS', 'Si lees esto, el envío de correo de TallerOS funciona.', '<p>Si lees esto, el envío de correo de <b>TallerOS</b> funciona.</p>');
    res.json({ ok: r.provider !== 'demo', proveedor, remitente, destino, detalle: r.provider === 'demo' ? 'No hay proveedor de correo configurado en Render (falta RESEND_API_KEY o SMTP_HOST): el correo solo se escribe en el log y NO se envía.' : 'Enviado correctamente a ' + destino + '. Revisa también spam.' });
  } catch (e) {
    res.json({ ok: false, proveedor, remitente, destino, detalle: e.message });
  }
});

module.exports = router;
