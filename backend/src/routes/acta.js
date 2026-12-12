// GET /api/acta/:tallerId/:vehId  → devuelve el ACTA en HTML (imprimible / PDF)
const express = require('express');
const { query } = require('../db');
const { generarActaHTML, generarTrabajoHTML, generarCotizacionHTML, generarResumenEsperaHTML } = require('../services/acta');
const { generarActaPDF, generarTrabajoPDF } = require('../services/pdfkit-acta');

const router = express.Router();

// Descarga una imagen (la firma guardada como foto) y la convierte a "data URI"
// (el archivo incrustado directo en el texto) — así el HTML resultante nunca
// depende de que el que lo vea después tenga sesión iniciada o permiso para
// acceder a esa imagen por su cuenta; ya viene incluida.
async function incrustarImagen(url) {
  if (!url) return url;
  // Si ya viene como un SVG "codificado en texto" (data:image/svg+xml;charset=utf-8,...),
  // lo pasamos a base64 — es exactamente el mismo dibujo, pero en un formato que
  // html2canvas (usado al compartir por WhatsApp desde el dashboard) sí sabe leer
  // bien; el navegador normal lee ambos formatos igual, por eso ahí siempre se vio bien.
  const urlEncoded = /^data:image\/svg\+xml(?:;charset=utf-8)?,([\s\S]*)$/i.exec(url);
  if (urlEncoded) {
    try {
      const decodificado = decodeURIComponent(urlEncoded[1]);
      return `data:image/svg+xml;base64,${Buffer.from(decodificado, 'utf-8').toString('base64')}`;
    } catch (e) {
      console.error('[acta] No se pudo convertir firma SVG a base64:', e.message);
      return url;
    }
  }
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return url;
    const tipo = resp.headers.get('content-type') || 'image/png';
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > 3 * 1024 * 1024) return url; // muy pesada, mejor no incrustarla
    return `data:${tipo};base64,${buf.toString('base64')}`;
  } catch (e) {
    console.error('[acta] No se pudo incrustar imagen de firma:', url, e.message);
    return url;
  }
}

// Reemplaza firmaCliImg/firmaRecImg (si son URLs) por su versión incrustada.
async function incrustarFirmas(recepcion) {
  if (!recepcion) return recepcion;
  const r = { ...recepcion };
  if (r.firmaCliImg) r.firmaCliImg = await incrustarImagen(r.firmaCliImg);
  if (r.firmaRecImg) r.firmaRecImg = await incrustarImagen(r.firmaRecImg);
  return r;
}

// Versión SIN firmas para nada (deja las cajas vacías) — la usa el botón de
// WhatsApp para la "foto de fondo", así la firma real nunca llega a existir en
// esa captura y se pega aparte después, ya en su tamaño y posición correctos.
function sinFirmas(recepcion) {
  if (!recepcion) return recepcion;
  const r = { ...recepcion };
  delete r.firmaCliImg; delete r.firmaCli;
  delete r.firmaRecImg; delete r.firmaRec;
  return r;
}

// GET /api/resumen-espera/:tallerId → resumen en HTML/PDF de los vehículos en espera
router.get('/resumen-espera/:tallerId', async (req, res) => {
  const tallerId = Number(req.params.tallerId);
  try {
    const taller = (await query('SELECT * FROM talleres WHERE id=$1', [tallerId])).rows[0] || { nombre: 'TallerOS' };
    const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
    let d = st ? st.data : {}; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
    const hoy = new Date();
    const estado = req.query.estado || 'espera';
    const FILTROS = {
      espera: (v) => !v.status || v.status === 'espera' || v.status === 'reprog',
      rep: (v) => v.status === 'rep' || v.status === 'wait',
      term: (v) => v.status === 'term' || v.status === 'ent',
      todos: () => true,
    };
    const filtro = FILTROS[estado] || FILTROS.espera;
    const items = (d.vehicles || []).filter((v) => v.activo !== false && v.recepcion && filtro(v)).map((v) => {
      const ing = v.ingreso ? new Date(v.ingreso) : hoy;
      const dias = Math.max(0, Math.round((hoy - ing) / 86400000));
      return { ...v, dias };
    });
    if (req.query.formato === 'pdf') {
      const buf = await require('../services/pdfkit-docs').generarResumenPDF({ taller, items, estado });
      return res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="resumen.pdf"').send(buf);
    }
    let html = generarResumenEsperaHTML({ taller, items, estado });
    if (req.query.raw) html = html.replace(/<!--TOOLBAR_START-->[\s\S]*?<!--TOOLBAR_END-->/, '');
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
  } catch (e) {
    res.status(500).send('<h3>Error al generar el resumen: ' + e.message + '</h3>');
  }
});

// GET /api/cotizacion/:tallerId/:cotId → devuelve la COTIZACIÓN en HTML (imprimible / PDF)
router.get('/cotizacion/:tallerId/:cotId', async (req, res) => {
  const tallerId = Number(req.params.tallerId);
  const cotId = req.params.cotId;
  try {
    const taller = (await query('SELECT * FROM talleres WHERE id=$1', [tallerId])).rows[0] || { nombre: 'TallerOS' };
    const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
    let d = st ? st.data : {}; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }

    let cot;
    if (String(cotId).startsWith('cita-')) {
      const citaId = Number(String(cotId).slice(5));
      const cita = (d.citas || []).find((c) => c.id === citaId);
      if (!cita) return res.status(404).send('<h3>Cotización no encontrada</h3>');
      cot = { id: cotId, num: null, cliente: cita.cliente, vehiculo: cita.vehiculo, placa: cita.placa, items: cita.repuestos || [], monto: cita.monto || 0, descuento: cita.descuento || 0, fecha: cita.fecha };
    } else {
      cot = (d.cotizaciones || []).find((c) => String(c.id) === String(cotId));
    }
    if (!cot) return res.status(404).send('<h3>Cotización no encontrada</h3>');
    const cli = (d.clients || []).find((c) => c.n === cot.cliente) || { n: cot.cliente };
    const veh = (d.vehicles || []).find((v) => v.model === cot.vehiculo && v.plate === cot.placa) || null;
    const moneda = (d.config && d.config.currency && d.config.currency.sym) || 'Bs.';

    if (req.query.formato === 'pdf') {
      const buf = await require('../services/pdfkit-docs').generarCotizacionPDF({ taller, cliente: cli, vehiculo: veh, cot, moneda });
      return res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="cotizacion.pdf"').send(buf);
    }
    let html = generarCotizacionHTML({ taller, cliente: cli, vehiculo: veh, cot, moneda });
    if (req.query.raw) html = html.replace(/<!--TOOLBAR_START-->[\s\S]*?<!--TOOLBAR_END-->/, '');
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
  } catch (e) {
    res.status(500).send('<h3>Error al generar la cotización: ' + e.message + '</h3>');
  }
});


// Cada trabajo cobrado queda en d.history con una copia (snapshot) de lo que se hizo.
// Con ?hist=<id> se muestra ESE trabajo; sin él, el más reciente del vehículo.
function _histDe(d, vehId, histId) {
  const lista = d.history || [];
  if (histId) return lista.find((h) => Number(h.id) === Number(histId)) || null;
  return lista.find((h) => h.vehId === vehId) || null; // el historial va de más nuevo a más viejo
}
function _vehDesdeHist(vehActual, h, vehId) {
  const base = vehActual || {};
  return {
    ...base, id: vehId, model: h.veh || base.model, plate: h.placa || base.plate, owner: h.cliente || base.owner,
    mech: h.mech || base.mech, mechsExtra: h.mechsExtra || [], motivo: h.trabajo || base.motivo,
    recepcion: h.recepcion || base.recepcion, recepDamages: h.damages || [], recepLados: h.lados || [],
    advances: h.advances || [], numOrden: h.numOrden || (h.recepcion && h.recepcion.numOrden) || undefined, ingreso: h.ingreso || base.ingreso,
  };
}
// Un avance con varias fotos se imprime como una hoja por foto (el PDF espera una foto por avance)
function _expandirFotos(avs) {
  const out = [];
  (avs || []).forEach((a) => {
    const fs = Array.isArray(a.fotos) && a.fotos.length ? a.fotos : (a.foto ? [a.foto] : []);
    const txts = Array.isArray(a.fotosTxt) ? a.fotosTxt : [];
    if (fs.length <= 1) { out.push(fs.length ? { ...a, foto: fs[0], txt: txts[0] || a.txt || '' } : a); return; }
    fs.forEach((u, i) => out.push({ ...a, foto: u, fotos: undefined, txt: txts[i] || '', foto_n: i + 1, foto_de: fs.length, video: i === 0 ? a.video : undefined, videoThumb: i === 0 ? a.videoThumb : undefined }));
  });
  return out;
}
// Para el PDF: las fotos que están en la nube (https) se descargan y se incrustan; si no, no salen en el PDF.
async function _incrustarFotosAvances(avs) {
  const lista = (avs || []).filter((a) => a && typeof a.foto === 'string' && /^https?:\/\//i.test(a.foto));
  for (let i = 0; i < lista.length; i += 4) {
    await Promise.all(lista.slice(i, i + 4).map(async (a) => {
      try {
        const r = await fetch(a.foto, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) return;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 6 * 1024 * 1024) return;
        const tipo = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
        a.foto = `data:${tipo};base64,${buf.toString('base64')}`;
      } catch (e) { /* queda el enlace */ }
    }));
  }
  return avs;
}
function _servicios(hist, precioBase, veh) {
  const mats = (hist && hist.materiales) || [];
  const base = hist && hist.servicios && hist.servicios.length ? hist.servicios
    : [{ desc: (veh.recepcion && veh.recepcion.trabajo) || veh.motivo || '', precio: hist && hist.montoServicio != null ? hist.montoServicio : precioBase }];
  // Si el repuesto lo trajo el cliente no lleva precio: solo el detalle y la cantidad.
  const filas = [...base, ...mats.map((m) => (m.delCliente
    ? { desc: 'Repuesto suministrado por el cliente: ' + (m.nombre || '') + (m.cant && +m.cant > 1 ? ' x' + m.cant : ''), precio: '' }
    : { desc: 'Repuesto / material: ' + (m.nombre || '') + (m.cant && +m.cant > 1 ? ' x' + m.cant : ''), precio: (+m.precio || 0) * (+m.cant || 1) }))];
  if (hist && mats.length && +hist.total) filas.push({ desc: 'TOTAL (servicio + materiales)', precio: +hist.total });
  return filas;
}

router.get('/acta/:tallerId/:vehId', async (req, res) => {
  const tallerId = Number(req.params.tallerId);
  const vehId = Number(req.params.vehId);
  try {
    const taller = (await query('SELECT * FROM talleres WHERE id=$1', [tallerId])).rows[0] || { nombre: 'TallerOS' };
    const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
    let d = st ? st.data : {}; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }

    const vehActual = (d.vehicles || []).find((v) => v.id === vehId);
    const histSel = req.query.hist ? _histDe(d, vehId, req.query.hist) : null;
    let veh = histSel ? _vehDesdeHist(vehActual, histSel, vehId) : vehActual;
    if (!veh) return res.status(404).send('<h3>Vehículo no encontrado</h3>');
    const cli = (d.clients || []).find((c) => c.n === veh.owner) || { n: veh.owner };

    // El pago solo aplica si ESTE ingreso ya fue cobrado/entregado.
    // Una recepción nueva (aunque sea el mismo carro) NO debe mostrar el monto anterior.
    const yaCobrado = !!histSel || veh.cerrada === true || veh.entregado === true || veh.status === 'ent';
    const hist = histSel || (yaCobrado ? _histDe(d, vehId) : null);
    const precio = hist ? hist.total : '';
    const pago = hist ? { total: hist.total || 0, pagado: hist.pagado || 0, saldo: hist.saldo != null ? hist.saldo : Math.max(0, (hist.total || 0) - (hist.pagado || 0)) } : null;
    const moneda = (d.config && d.config.currency && d.config.currency.sym) || 'Bs.';

    const proto = req.headers['x-forwarded-proto'] || req.protocol;
    const baseUrl = `${proto}://${req.get('host')}`;

    const datosActa = {
      taller,
      cliente: cli,
      vehiculo: veh,
      recepcion: req.query.sinfirmas === '1' ? sinFirmas(veh.recepcion || {}) : await incrustarFirmas(veh.recepcion || {}),
      damages: veh.recepDamages || [],
      lados: veh.recepLados || [],
      orden: veh.numOrden ? "OS" + String(veh.numOrden).padStart(4, "0") : veh.id,
      precio,
      servicios: _servicios(hist, precio, veh),
      pago,
      moneda,
      avances: _expandirFotos(veh.advances || []),
      baseUrl,
    };
    // ?formato=pdf → PDF real dibujado directamente (PDFKit) — no necesita Chrome para
    // nada, así que no puede fallar por eso; el Acta siempre queda en la hoja 1.
    if (req.query.formato === 'pdf') {
      try {
        const buffer = await generarActaPDF(datosActa);
        console.log('[pdf] Acta generada con exito, tamaño:', buffer.length, 'bytes');
        res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="acta.pdf"').send(buffer);
        return;
      } catch (e) {
        console.error('[pdf] No se pudo generar el PDF con PDFKit:', e.message, e.stack);
        console.error('[pdf] Datos que causaron el error:', JSON.stringify(datosActa).slice(0, 3000));
      }
    }
    let html = generarActaHTML(datosActa);
    // ?raw=1 → sin la barra de botones (para generar PDF desde la app)
    if (req.query.raw) html = html.replace(/<!--TOOLBAR_START-->[\s\S]*?<!--TOOLBAR_END-->/, '');
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
  } catch (e) {
    res.status(500).send('<h3>Error al generar el acta: ' + e.message + '</h3>');
  }
});

// GET /api/trabajo/:tallerId/:vehId → informe de TRABAJO REALIZADO (ficha + fotos + avances)
router.get('/trabajo/:tallerId/:vehId', async (req, res) => {
  const tallerId = Number(req.params.tallerId);
  const vehId = Number(req.params.vehId);
  try {
    const taller = (await query('SELECT * FROM talleres WHERE id=$1', [tallerId])).rows[0] || { nombre: 'TallerOS' };
    const st = (await query('SELECT data FROM app_state WHERE taller_id=$1', [tallerId])).rows[0];
    let d = st ? st.data : {}; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
    // buscar en vehículos activos o en historial
    const vehActual = (d.vehicles || []).find((v) => v.id === vehId);
    const histSel = req.query.hist ? _histDe(d, vehId, req.query.hist) : null;
    let veh = histSel ? _vehDesdeHist(vehActual, histSel, vehId) : vehActual;
    const yaCobrado = !!histSel || (veh && (veh.cerrada === true || veh.entregado === true || veh.status === 'ent'));
    const hist = histSel || (yaCobrado ? _histDe(d, vehId) : null);
    if (!veh && hist) veh = _vehDesdeHist(null, hist, vehId);
    if (!veh) return res.status(404).send('<h3>Vehículo no encontrado</h3>');
    const cli = (d.clients || []).find((c) => c.n === veh.owner) || { n: veh.owner };
    const moneda = (d.config && d.config.currency && d.config.currency.sym) || 'Bs.';
    const pago = hist ? { total: hist.total || 0, pagado: hist.pagado || 0, saldo: hist.saldo != null ? hist.saldo : Math.max(0, (hist.total || 0) - (hist.pagado || 0)) } : null;
    const proto = req.headers['x-forwarded-proto'] || req.protocol;
    const baseUrl = `${proto}://${req.get('host')}`;
    const datosTrabajo = {
      taller, cliente: cli, vehiculo: veh, recepcion: req.query.sinfirmas === '1' ? sinFirmas(veh.recepcion || {}) : await incrustarFirmas(veh.recepcion || {}),
      damages: veh.recepDamages || [], lados: veh.recepLados || [], orden: veh.numOrden ? "OS" + String(veh.numOrden).padStart(4, "0") : veh.id,
      precio: hist ? hist.total : (veh.cost || ''),
      servicios: _servicios(hist, hist ? hist.total : (veh.cost || ''), veh),
      pago, moneda, avances: _expandirFotos(veh.advances || []), baseUrl,
    };
    if (req.query.formato === 'pdf') {
      try {
        await _incrustarFotosAvances(datosTrabajo.avances);
        const buffer = await generarTrabajoPDF(datosTrabajo);
        console.log('[pdf] Trabajo generado con exito, tamaño:', buffer.length, 'bytes');
        res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="trabajo.pdf"').send(buffer);
        return;
      } catch (e) {
        console.error('[pdf] No se pudo generar el PDF con PDFKit:', e.message, e.stack);
        console.error('[pdf] Datos que causaron el error:', JSON.stringify(datosTrabajo).slice(0, 3000));
      }
    }
    let html = generarTrabajoHTML(datosTrabajo);
    if (req.query.raw) html = html.replace(/<!--TOOLBAR_START-->[\s\S]*?<!--TOOLBAR_END-->/, '');
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
  } catch (e) {
    res.status(500).send('<h3>Error al generar el informe: ' + e.message + '</h3>');
  }
});

module.exports = router;
