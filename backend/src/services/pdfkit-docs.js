// PDF real (PDFKit) de la Cotización y del Resumen de vehículos — sin depender de expo-print en el teléfono.
const PDFDocument = require('pdfkit');
const AZUL = '#16406b';
const limpiar = (s) => (s == null ? '' : String(s)
  .replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4')
  .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim());
const num = (n) => Number(n || 0).toLocaleString('es-VE');
const M = 36, W = 595.28 - 72;

function nuevo() {
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
  const chunks = [];
  const fin = new Promise((res, rej) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => res(Buffer.concat(chunks))); doc.on('error', rej); });
  return { doc, fin };
}
function cabecera(doc, taller, titulo, sub, derecha) {
  doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(19).text(limpiar(taller.nombre || 'TallerOS'), M, M, { width: W * 0.6 });
  doc.fillColor('#666').font('Helvetica').fontSize(8).text(limpiar(taller.rubro || 'TALLER AUTOMOTRIZ').toUpperCase(), M, doc.y + 1, { width: W * 0.6 });
  doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(17).text(titulo, M + W * 0.55, M, { width: W * 0.45, align: 'right' });
  doc.fillColor('#666').font('Helvetica').fontSize(8.5).text(sub, M + W * 0.55, doc.y + 1, { width: W * 0.45, align: 'right' });
  let y = Math.max(doc.y, M + 44);
  (derecha || []).forEach((l) => { doc.fillColor('#333').font('Helvetica').fontSize(9).text(l, M + W * 0.55, y, { width: W * 0.45, align: 'right' }); y += 12; });
  y += 6;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.5).strokeColor(AZUL).stroke();
  return y + 12;
}
function caja(doc, x, y, w, titulo, filas) {
  doc.rect(x, y, w, 16).fill(AZUL);
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9).text(titulo, x + 8, y + 4, { width: w - 16 });
  let yy = y + 20;
  filas.forEach(([k, v]) => {
    doc.fillColor('#667').font('Helvetica').fontSize(9).text(k, x + 8, yy, { width: 88 });
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(limpiar(v) || '-', x + 98, yy, { width: w - 106 });
    yy += Math.max(13, doc.heightOfString(limpiar(v) || '-', { width: w - 106 }) + 3);
  });
  doc.rect(x, y, w, yy - y + 2).lineWidth(0.6).strokeColor('#d7dee6').stroke();
  return yy + 2;
}

function generarCotizacionPDF(o = {}) {
  const { doc, fin } = nuevo();
  try {
    const taller = o.taller || {}, cli = o.cliente || {}, veh = o.vehiculo || {}, cot = o.cot || {}, mon = o.moneda || 'Bs.';
    const items = cot.items || [];
    const servicios = items.filter((it) => (it.tipo || 'servicio') !== 'repuesto');
    const repuestos = items.filter((it) => it.tipo === 'repuesto');
    const sub = (a) => a.reduce((t, it) => t + (+it.p || 0) * (+it.cant || 1), 0);
    const subS = sub(servicios), subR = sub(repuestos), desc = +cot.descuento || 0, total = Math.max(0, subS + subR - desc);
    const numTxt = cot.num ? 'P-' + String(cot.num).padStart(6, '0') : String(cot.id || '');
    let y = cabecera(doc, taller, 'COTIZACION', 'DETALLE DE SERVICIOS Y REPUESTOS', ['N° COTIZACION: ' + numTxt, 'FECHA: ' + limpiar(cot.fecha || '')]);
    const w2 = (W - 10) / 2;
    const y1 = caja(doc, M, y, w2, 'DATOS DEL CLIENTE', [['Nombre:', cli.n || cli.nombre || cot.cliente], [(cli.tipoDoc || 'Documento') + ':', cli.doc || cot.doc], ['Telefono:', cli.tel || cot.tel], ['Correo:', cli.correo]]);
    const y2 = caja(doc, M + w2 + 10, y, w2, 'DATOS DEL VEHICULO', [['Vehiculo:', veh.model || cot.vehiculo], ['Placa:', veh.plate || cot.placa], ['Año:', veh.anio || cot.anio], ['Color:', veh.color]]);
    y = Math.max(y1, y2) + 14;
    const cols = [{ t: 'Codigo', w: 44 }, { t: 'Descripcion', w: 170 }, { t: 'Detalle', w: 140 }, { t: 'Cant.', w: 36, a: 'center' }, { t: 'P. unit.', w: 66, a: 'right' }, { t: 'Subtotal', w: W - 456, a: 'right' }];
    const encab = () => {
      doc.rect(M, y, W, 15).fill(AZUL); let x = M;
      cols.forEach((c) => { doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8.5).text(c.t, x + 4, y + 4, { width: c.w - 8, align: c.a || 'left' }); x += c.w; });
      y += 17;
    };
    encab();
    const grupo = (titulo, lista, pref) => {
      if (!lista.length) return;
      doc.rect(M, y, W, 14).fill('#eef3f8'); doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(9).text(titulo, M + 4, y + 3); y += 16;
      lista.forEach((it, i) => {
        const celdas = [pref + String(i + 1).padStart(3, '0'), limpiar(it.n), limpiar(it.detalle), String(it.cant || 1), mon + ' ' + num(it.p), mon + ' ' + num((it.p || 0) * (it.cant || 1))];
        const h = Math.max(14, ...celdas.map((t, k) => doc.font('Helvetica').fontSize(8.5).heightOfString(t, { width: cols[k].w - 8 }) + 5));
        if (y + h > 760) { doc.addPage(); y = M; encab(); }
        let x = M;
        celdas.forEach((t, k) => { doc.fillColor('#222').font('Helvetica').fontSize(8.5).text(t, x + 4, y + 2, { width: cols[k].w - 8, align: cols[k].a || 'left' }); x += cols[k].w; });
        y += h; doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.4).strokeColor('#e2e6ea').stroke();
      });
    };
    grupo('SERVICIOS', servicios, 'S'); grupo('REPUESTOS', repuestos, 'R');
    if (!items.length) { doc.fillColor('#888').font('Helvetica').fontSize(9).text('Sin items.', M, y + 4, { width: W, align: 'center' }); y += 20; }
    y += 12;
    if (y > 640) { doc.addPage(); y = M; }
    const obs = limpiar(cot.obs) || 'Cotizacion sujeta a revision previa del vehiculo.';
    doc.rect(M, y, W * 0.56, 80).lineWidth(0.6).strokeColor('#d7dee6').stroke();
    doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(9).text('OBSERVACIONES', M + 8, y + 6);
    doc.fillColor('#444').font('Helvetica').fontSize(9).text(obs, M + 8, y + 20, { width: W * 0.56 - 16, height: 56 });
    const rx = M + W * 0.6, rw = W * 0.4; let ry = y;
    [['Subtotal servicios', subS], ['Subtotal repuestos', subR], ['Descuento', desc]].forEach(([k, v]) => {
      doc.fillColor('#333').font('Helvetica').fontSize(9.5).text(k, rx, ry, { width: rw * 0.5 }); doc.font('Helvetica-Bold').text(mon + ' ' + num(v), rx + rw * 0.4, ry, { width: rw * 0.6, align: 'right' }); ry += 15;
    });
    doc.moveTo(rx, ry).lineTo(rx + rw, ry).lineWidth(1.5).strokeColor(AZUL).stroke();
    doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(13).text('TOTAL', rx, ry + 6, { width: rw * 0.4 }); doc.text(mon + ' ' + num(total), rx + rw * 0.3, ry + 6, { width: rw * 0.7, align: 'right' });
    y += 100;
    doc.fillColor('#444').font('Helvetica-Bold').fontSize(8.5).text('Condiciones:', M, y);
    doc.font('Helvetica').text('- Este presupuesto tiene una validez de 7 dias.\n- Los precios pueden variar sin previo aviso.\n- Cualquier servicio adicional sera cotizado previamente.', M, y + 12, { width: W });
    y += 62;
    doc.moveTo(M + 20, y + 20).lineTo(M + 200, y + 20).lineWidth(0.7).strokeColor('#333').stroke().moveTo(M + W - 200, y + 20).lineTo(M + W - 20, y + 20).stroke();
    doc.fillColor('#333').fontSize(8.5).text('Firma del Cliente', M + 20, y + 24, { width: 180, align: 'center' }).text('Firma del Taller', M + W - 200, y + 24, { width: 180, align: 'center' });
    doc.fillColor('#666').fontSize(8.5).text('Gracias por confiar en ' + limpiar(taller.nombre || 'nosotros') + '!', M, y + 50, { width: W, align: 'center' });
    doc.end();
  } catch (e) { try { doc.end(); } catch (x) {} return Promise.reject(e); }
  return fin;
}

function generarResumenPDF(o = {}) {
  const { doc, fin } = nuevo();
  try {
    const taller = o.taller || {}, items = o.items || [];
    const ST = { espera: 'En espera', reprog: 'Reprogramado', rep: 'En proceso', wait: 'Espera de repuesto', term: 'Terminado', ent: 'Entregado' };
    const TIT = { espera: 'Vehiculos en espera', rep: 'Vehiculos en reparacion', term: 'Vehiculos terminados', todos: 'Todos los vehiculos' };
    let y = cabecera(doc, taller, (TIT[o.estado] || TIT.espera).toUpperCase(), 'Generado el ' + new Date().toLocaleDateString('es-VE') + ' - ' + items.length + ' vehiculo(s)');
    const cols = [{ t: 'Vehiculo', w: 110 }, { t: 'Placa', w: 60 }, { t: 'Cliente', w: 100 }, { t: 'Motivo', w: 100 }, { t: 'Estado', w: 60 }, { t: 'Ingreso', w: 50 }, { t: 'Dias', w: W - 480, a: 'right' }];
    const encab = () => { doc.rect(M, y, W, 15).fill(AZUL); let x = M; cols.forEach((c) => { doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8.5).text(c.t, x + 4, y + 4, { width: c.w - 6, align: c.a || 'left' }); x += c.w; }); y += 17; };
    encab();
    if (!items.length) doc.fillColor('#888').font('Helvetica').fontSize(10).text('No hay vehiculos en este estado.', M, y + 6, { width: W, align: 'center' });
    items.forEach((v) => {
      const celdas = [v.model, v.plate, v.owner, v.motivo, ST[v.status] || 'En espera', v.ingreso ? new Date(v.ingreso).toLocaleDateString('es-VE') : '-', String(v.dias || 0)].map(limpiar);
      const h = Math.max(15, ...celdas.map((t, k) => doc.font('Helvetica').fontSize(8.5).heightOfString(t, { width: cols[k].w - 6 }) + 6));
      if (y + h > 800) { doc.addPage(); y = M; encab(); }
      let x = M; celdas.forEach((t, k) => { doc.fillColor('#222').font('Helvetica').fontSize(8.5).text(t, x + 4, y + 3, { width: cols[k].w - 6, align: cols[k].a || 'left' }); x += cols[k].w; });
      y += h; doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.4).strokeColor('#e2e6ea').stroke();
    });
    doc.end();
  } catch (e) { try { doc.end(); } catch (x) {} return Promise.reject(e); }
  return fin;
}
module.exports = { generarCotizacionPDF, generarResumenPDF };
