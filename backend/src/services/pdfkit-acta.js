// Genera el Acta y el informe de Trabajo Realizado como PDF real, dibujado
// directamente con PDFKit — sin necesitar Chrome/Puppeteer para nada. Al controlar
// manualmente cada salto de página, el Acta SIEMPRE queda en la hoja 1, y las fotos
// NUNCA se cortan a la mitad (se decide explícitamente cuándo empieza cada hoja).
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');

const PAGE_W = 595.28, PAGE_H = 841.89; // A4 en puntos (72pt = 1 pulgada)
const M = 24; // margen
const IMG_DIR = path.join(__dirname, '..', '..', '..', 'web-admin', 'img');

const CAR_IMG = { Superior: 'car-sup.png', Frontal: 'car-front.png', 'Lateral Izquierdo': 'car-izq.png', 'Lateral Derecho': 'car-izq.png', Posterior: 'car-post.png' };
const SEV_COLOR = { leve: '#2563eb', moderado: '#d97706', grave: '#dc2626' };

// Limpia cualquier texto que venga de la base de datos (no lo escribimos nosotros,
// puede traer símbolos que las fuentes básicas del PDF no soportan y rompan el dibujo
// — como el símbolo de fracción ½, o algún emoji). Los reemplaza por algo seguro.
function limpiarTexto(s) {
  if (s == null) return '';
  return String(s)
    .replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4')
    .replace(/[☑☒✓✔]/g, '[X]')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ''); // quita emojis (rangos comunes)
}

function bufferDeBase64(dataUri) {
  if (!dataUri || typeof dataUri !== 'string') return null;
  const m = dataUri.match(/^data:image\/\w+;base64,(.+)$/);
  if (!m) return null;
  try { return Buffer.from(m[1], 'base64'); } catch (e) { return null; }
}

function caja(doc, x, y, w, h, titulo) {
  doc.rect(x, y, w, h).stroke('#111');
  if (titulo) {
    doc.rect(x, y, Math.min(140, w), 15).fill('#111');
    doc.fillColor('#fff').fontSize(8).font('Helvetica-Bold').text(titulo, x + 5, y + 4, { width: w - 10 });
    doc.fillColor('#111');
  }
}

function textoCampo(doc, x, y, label, valor, wLabel, w) {
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111').text(label + ':', x, y, { continued: false });
  doc.font('Helvetica').fontSize(9).text(limpiarTexto(valor), x + wLabel, y, { width: w - wLabel });
}

// Dibuja la hoja 1: el Acta de recepción completa.
function dibujarActa(doc, o) {
  const taller = o.taller || {};
  const cli = o.cliente || {};
  const v = o.vehiculo || {};
  const r = o.recepcion || {};
  const mon = o.moneda || 'Bs.';
  let y = M;

  // Cada sección va protegida por separado — si una falla (dato raro, imagen que no
  // carga, etc.) las demás secciones se siguen dibujando igual, en vez de perderse
  // todo lo que viene después.
  const seccion = (nombre, fn) => { try { fn(); } catch (e) { console.error('[pdfkit] Error en sección "' + nombre + '":', e.message); } };

  // --- Encabezado ---
  seccion('encabezado', () => {
    const hEnc = 62;
    doc.rect(M, y, PAGE_W - 2 * M, hEnc).stroke('#111');
    doc.moveTo(M + 130, y).lineTo(M + 130, y + hEnc).stroke('#111');
    const logoBuf = bufferDeBase64(taller.logo);
    if (logoBuf) { try { doc.image(logoBuf, M + 6, y + 6, { fit: [50, 30] }); } catch (e) {} }
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text(taller.nombre || 'TallerOS', M + 6, y + 40, { width: 118 });
    doc.font('Helvetica').fontSize(7).fillColor('#666').text('TALLER AUTOMOTRIZ', M + 6, y + 52);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text('ACTA DE INSPECCIÓN, RECEPCIÓN Y ENTREGA DE VEHÍCULO', M + 140, y + 6, { width: PAGE_W - 2 * M - 146, align: 'center' });
    const now = new Date();
    const infoY = y + 34;
    const colW = (PAGE_W - 2 * M - 130) / 4;
    [['FECHA', now.toLocaleDateString('es-VE')], ['HORA', now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })], ['LOCAL', taller.nombre || '-'], ['N ORDEN', o.orden || '']].forEach(([lbl, val], i) => {
      const cx = M + 140 + i * colW;
      doc.moveTo(cx, y + 26).lineTo(cx, y + hEnc).stroke('#ccc');
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#666').text(lbl, cx + 4, infoY - 8);
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text(String(val || ''), cx + 4, infoY + 3, { width: colW - 8 });
    });
    y += hEnc;
  });

  // --- Cliente / Vehículo ---
  const hCV = 74, wMid = (PAGE_W - 2 * M) / 2;
  seccion('cliente-vehiculo', () => {
    caja(doc, M, y, wMid, hCV, 'Datos del Cliente');
    caja(doc, M + wMid, y, wMid, hCV, 'Datos del Vehículo');
    let yy = y + 20;
    textoCampo(doc, M + 6, yy, 'Nombre', cli.n || '', 42, wMid - 12); yy += 12;
    textoCampo(doc, M + 6, yy, 'Cedula', cli.doc || '', 42, wMid - 12); yy += 12;
    textoCampo(doc, M + 6, yy, 'Celular', cli.tel || '', 42, wMid - 12); yy += 12;
    textoCampo(doc, M + 6, yy, 'Email', cli.correo || '', 42, wMid - 12);
    yy = y + 20;
    textoCampo(doc, M + wMid + 6, yy, 'Marca/Modelo', limpiarTexto(v.model || ''), 62, wMid - 12); yy += 12;
    textoCampo(doc, M + wMid + 6, yy, 'Placa', String(v.plate || ''), 62, wMid - 12); yy += 12;
    textoCampo(doc, M + wMid + 6, yy, 'Tipo/Color', String(r.tipoVeh || v.tipoVeh || '') + ' - ' + String(r.color || v.color || ''), 62, wMid - 12); yy += 12;
    textoCampo(doc, M + wMid + 6, yy, 'Km', String(v.km || r.km || ''), 62, wMid - 12);
  });
  y += hCV;

  // --- Accesorios / Documentos / Combustible-Prioridad-Batería ---
  const wDer = 130, wIzq = PAGE_W - 2 * M - wDer;
  const hAcc = r.bateria ? 106 : 60;
  seccion('accesorios-combustible', () => {
    caja(doc, M, y, wIzq, hAcc, 'Accesorios / Documentos');
    const acc = [].concat(r.accesorios || []).concat(r.documentos || []).filter((x) => typeof x === 'string');
    let ay = y + 20, col = 0;
    acc.slice(0, 8).forEach((a) => {
      const ax = M + 8 + (col % 2) * (wIzq / 2);
      doc.rect(ax, ay + 1, 7, 7).stroke('#333');
      doc.moveTo(ax + 1.2, ay + 4.5).lineTo(ax + 3, ay + 6.3).lineTo(ax + 6, ay + 1.5).stroke('#16a34a');
      doc.font('Helvetica').fontSize(7.5).fillColor('#111').text(limpiarTexto(a), ax + 11, ay, { width: wIzq / 2 - 16 });
      col++; if (col % 2 === 0) ay += 10;
    });

    caja(doc, M + wIzq, y, wDer, hAcc, 'Combustible');
    const combN = { 'E': 0, 'Vacío': 0, 'Vacio': 0, '\u215B': 12.5, '\u00BC': 25, '\u215C': 37.5, '\u00BD': 50, '\u215D': 62.5, '\u00BE': 75, '\u215E': 87.5, '1/4': 25, '1/2': 50, '3/4': 75, 'F': 100, 'Lleno': 100 };
    const combPct = combN[r.combustible] != null ? combN[r.combustible] : 50;
    const bx = M + wIzq + 10, bw = wDer - 20;
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#111').text(limpiarTexto(r.combustible || '1/2'), bx, y + 16, { width: bw, align: 'center' });
    doc.rect(bx, y + 32, bw, 5).fill('#eee');
    doc.rect(bx, y + 32, Math.max(2, bw * combPct / 100), 5).fill('#F5B700');
    doc.font('Helvetica').fontSize(6).fillColor('#666').text('E', bx, y + 39).text('F', bx + bw - 6, y + 39);
    doc.font('Helvetica').fontSize(6.5).fillColor('#666').text('Prioridad: ' + limpiarTexto(r.prioridad || 'Media'), bx, y + 48, { width: bw });

    if (r.bateria) {
      const yB = y + 60;
      const coloresMap = { negro: '#26282b', gris: '#5b5f66', azul: '#1e4d8f', rojo: '#8f1e1e', verde: '#1e6b3a', blanco: '#d8dadd', amarillo: '#c9a227', plateado: '#9aa0a6', plata: '#9aa0a6' };
      const colorTxt = (r.bateriaColor || '').toLowerCase().trim();
      const bodyColor = coloresMap[colorTxt] || '#2b2d31';
      const textColor = ['#d8dadd', '#9aa0a6', '#c9a227'].includes(bodyColor) ? '#111' : '#fff';
      doc.moveTo(bx, yB).lineTo(bx + bw, yB).stroke('#111');
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#111').text('Bateria' + (r.bateriaMarca ? ': ' + limpiarTexto(r.bateriaMarca) : ''), bx, yB + 4, { width: bw, align: 'center' });
      const cajaW = 66, cajaH = 24, cajaX = bx + (bw - cajaW) / 2, cajaY = yB + 14;
      doc.roundedRect(cajaX, cajaY, cajaW, cajaH, 3).fill(bodyColor);
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#16a34a').text('+', cajaX + 5, cajaY + 7);
      doc.fillColor(textColor).fontSize(7.5).text(r.bateriaAmperaje ? limpiarTexto(r.bateriaAmperaje) + 'A' : '', cajaX, cajaY + 8, { width: cajaW, align: 'center' });
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#dc2626').text('-', cajaX + cajaW - 11, cajaY + 5);
    }
  });
  y += hAcc;


  // --- Inspección visual (diagramas del vehículo) ---
  const lados = o.lados || [];
  if (lados.length) {
    seccion('inspeccion-visual', () => {
      const hTit = 14;
      doc.rect(M, y, PAGE_W - 2 * M, hTit).fill('#111');
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8).text('Inspeccion visual - vistas registradas', M + 5, y + 3);
      doc.fillColor('#111');
      y += hTit;
      const porFila = 3, wCelda = (PAGE_W - 2 * M) / porFila, hCelda = 78;
      lados.slice(0, 6).forEach((lado, i) => {
        const cx = M + (i % porFila) * wCelda, cy = y + Math.floor(i / porFila) * hCelda;
        doc.rect(cx, cy, wCelda, hCelda).stroke('#ccc');
        doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#666').text(String(lado || ''), cx, cy + 3, { width: wCelda, align: 'center' });
        const img = CAR_IMG[lado];
        if (img) { try { doc.image(path.join(IMG_DIR, img), cx + wCelda / 2 - 30, cy + 14, { width: 60 }); } catch (e) {} }
      });
      y += Math.ceil(lados.length / porFila) * hCelda;
    });
  }

  // --- Daños registrados ---
  const damages = o.damages || [];
  if (damages.length) {
    seccion('danos', () => {
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text('Danos registrados (' + damages.length + '):', M, y + 4);
      y += 14;
      damages.slice(0, 6).forEach((d, i) => {
        const col = i % 2, fila = Math.floor(i / 2);
        const sev = String(d.sev || 'leve').toLowerCase();
        doc.circle(M + col * 280 + 3, y + fila * 10 + 3, 3).fill(SEV_COLOR[sev] || '#2563eb');
        doc.fillColor('#111').font('Helvetica').fontSize(7.5).text('#' + (i + 1) + ' ' + String(d.tipo || '') + ' - ' + String(d.lado || '') + ' (' + String(d.sev || '') + ')', M + col * 280 + 10, y + fila * 10);
      });
      y += Math.ceil(damages.length / 2) * 10 + 6;
    });
  }

  // --- Servicios / Autorización ---
  // Cada servicio puede ocupar 1 o más renglones (ej. "Repuesto suministrado por el cliente: ...")
  doc.font('Helvetica').fontSize(8);
  const alturasServ = (o.servicios || []).slice(0, 14).map((sv) => Math.max(12, doc.heightOfString(limpiarTexto(String((sv && sv.desc) || '')), { width: wMid - 70 }) + 3));
  const hServ = Math.max(70, 24 + alturasServ.reduce((x, h) => x + h, 0));
  seccion('servicios-autorizacion', () => {
    caja(doc, M, y, wMid, hServ, 'Servicios Solicitados');
    const servicios = o.servicios || [];
    let sy = y + 20;
    servicios.slice(0, 14).forEach((s, k) => {
      doc.font('Helvetica').fontSize(8).fillColor('#111').text(limpiarTexto(String((s && s.desc) || '')), M + 6, sy, { width: wMid - 70 });
      doc.text(s && s.precio ? mon + ' ' + Number(s.precio).toLocaleString('es-VE') : '', M + wMid - 60, sy, { width: 54, align: 'right' });
      sy += alturasServ[k] || 12;
    });
    caja(doc, M + wMid, y, wMid, hServ, 'Autorizacion');
    doc.font('Helvetica').fontSize(6.5).fillColor('#333').text('Estoy de acuerdo con las condiciones de servicio y autorizo la reparacion con el material necesario.', M + wMid + 6, y + 18, { width: wMid - 12 });
    const firmaCliBuf = bufferDeBase64(r.firmaCliImg), firmaRecBuf = bufferDeBase64(r.firmaRecImg);
    const fw = (wMid - 20) / 2;
    if (firmaCliBuf) { try { doc.image(firmaCliBuf, M + wMid + 6, y + 36, { fit: [fw, 24] }); } catch (e) {} }
    if (firmaRecBuf) { try { doc.image(firmaRecBuf, M + wMid + 12 + fw, y + 36, { fit: [fw, 24] }); } catch (e) {} }
    doc.moveTo(M + wMid + 6, y + hServ - 10).lineTo(M + wMid + 6 + fw, y + hServ - 10).stroke('#999');
    doc.moveTo(M + wMid + 12 + fw, y + hServ - 10).lineTo(M + wMid + 6 + 2 * fw + 6, y + hServ - 10).stroke('#999');
    doc.font('Helvetica').fontSize(6).fillColor('#666').text('Firma del Cliente', M + wMid + 6, y + hServ - 8, { width: fw, align: 'center' });
    doc.font('Helvetica').fontSize(6).text('Firma del Recepcionista', M + wMid + 12 + fw, y + hServ - 8, { width: fw, align: 'center' });
  });
  y += hServ;

  // --- Observaciones ---
  if (r.obs && r.obs !== '-' && r.obs !== '-') {
    seccion('observaciones', () => {
      const hObs = 40;
      doc.rect(M, y, PAGE_W - 2 * M, hObs).stroke('#111');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111').text('Observaciones:', M + 6, y + 5, { continued: true });
      doc.font('Helvetica').fontSize(7.5).text(' ' + limpiarTexto(r.obs), { width: PAGE_W - 2 * M - 12 });
      y += hObs;
    });
  }

  // --- Condiciones del servicio ---
  seccion('condiciones', () => {
    const cond = taller.condiciones || '1) Si el vehiculo no se recoge una vez terminado el trabajo, se cobrara resguardo por dia. 2) Es necesario liquidar el 100% del servicio para entregar la unidad.';
    const hCond = 50;
    doc.rect(M, y, PAGE_W - 2 * M, hCond).stroke('#111');
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Condiciones del Servicio:', M + 6, y + 5);
    doc.font('Helvetica').fontSize(6.5).fillColor('#444').text(limpiarTexto(cond), M + 6, y + 15, { width: PAGE_W - 2 * M - 12, height: hCond - 20, ellipsis: true });
  });
}

// Dibuja las hojas de "Trabajo realizado" (nuevo diseño):
//  1) Evolución del avance: una sola línea con los porcentajes (10% > 40% > 100%) y su fecha.
//  2) Registro de movimientos: tabla compacta (fecha y hora, quién, detalle) — sin fotos.
//  3) Fotos del trabajo: cuadrícula de 2 columnas, cada foto con fecha, quién la tomó,
//     el avance y el COMENTARIO que el técnico escribió sobre esa foto.
const { fmtFH, porcentajeDe } = require('./fechas');
function dibujarBitacora(doc, avances, orden, veh) {
  const ENC_H = 16;
  const ANCHO = PAGE_W - 2 * M;
  let y;

  function hoja(titulo) {
    doc.addPage({ size: 'A4', margin: 0 });
    doc.rect(M, M, ANCHO, ENC_H).fill('#111');
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9).text(limpiarTexto(titulo || 'TRABAJO REALIZADO'), M + 6, M + 4);
    doc.fillColor('#111');
    y = M + ENC_H + 12;
  }
  function seccion(titulo) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text(limpiarTexto(titulo), M, y);
    y += 15;
    doc.moveTo(M, y - 3).lineTo(M + ANCHO, y - 3).lineWidth(0.6).strokeColor('#F5B700').stroke();
    y += 2;
  }
  const quien = (a) => limpiarTexto(a.m || '');
  const cuando = (a) => (a.at ? fmtFH(a.at) : limpiarTexto(a.ago || ''));

  const lista = (avances || []).filter(Boolean);
  const conFoto = lista.filter((a) => a.foto || a.video);
  const pasos = lista.filter((a) => porcentajeDe(a) != null);
  const movs = lista.filter((a) => !(a.foto || a.video) && porcentajeDe(a) == null && a.type !== 'recep');

  hoja('TRABAJO REALIZADO - Resumen');
  if (!lista.length) {
    doc.font('Helvetica').fontSize(9).fillColor('#888').text('Sin avances registrados.', M + 10, y);
    return;
  }

  // 1) Evolución del avance
  if (pasos.length) {
    seccion('Evolución del avance');
    const chipW = 96, chipH = 34, gap = 14;
    const porFila = Math.max(1, Math.floor((ANCHO + gap) / (chipW + gap)));
    pasos.forEach((a, k) => {
      const col = k % porFila;
      if (col === 0 && k > 0) y += chipH + 10;
      const x = M + col * (chipW + gap);
      doc.roundedRect(x, y, chipW, chipH, 6).fillAndStroke('#fff8e1', '#F5B700');
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111').text(porcentajeDe(a) + '%', x, y + 4, { width: chipW, align: 'center' });
      doc.font('Helvetica').fontSize(6.8).fillColor('#666').text(cuando(a), x + 2, y + 21, { width: chipW - 4, align: 'center' });
      if (col < porFila - 1 && k < pasos.length - 1) doc.font('Helvetica-Bold').fontSize(11).fillColor('#F5B700').text('>', x + chipW + 3, y + 10, { width: gap - 4, align: 'center' });
    });
    y += chipH + 16;
  }

  // 2) Registro de movimientos (tabla)
  if (movs.length) {
    const cF = 92, cQ = 100, cD = ANCHO - cF - cQ;
    const cabecera = () => {
      doc.rect(M, y, ANCHO, 15).fill('#111');
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8);
      doc.text('Fecha y hora', M + 5, y + 4, { width: cF - 6 });
      doc.text('Quién', M + cF + 5, y + 4, { width: cQ - 6 });
      doc.text('Detalle', M + cF + cQ + 5, y + 4, { width: cD - 10 });
      doc.fillColor('#111'); y += 15;
    };
    if (y > PAGE_H - M - 80) hoja('TRABAJO REALIZADO - Movimientos');
    seccion('Registro de movimientos');
    cabecera();
    movs.forEach((a, k) => {
      doc.font('Helvetica').fontSize(8.5);
      const det = limpiarTexto(a.t || 'Avance');
      const h = Math.max(16, doc.heightOfString(det, { width: cD - 10 }) + 8, doc.heightOfString(quien(a), { width: cQ - 8 }) + 8);
      if (y + h > PAGE_H - M) { hoja('TRABAJO REALIZADO - Movimientos'); cabecera(); }
      if (k % 2 === 0) doc.rect(M, y, ANCHO, h).fill('#f6f7f9');
      doc.fillColor('#333').font('Helvetica').fontSize(8).text(cuando(a), M + 5, y + 4, { width: cF - 8 });
      doc.fillColor('#333').text(quien(a), M + cF + 5, y + 4, { width: cQ - 8 });
      doc.fillColor('#111').fontSize(8.5).text(det, M + cF + cQ + 5, y + 4, { width: cD - 10 });
      y += h;
    });
    doc.rect(M, y - 0.5, ANCHO, 0.5).fill('#ccc');
    y += 14;
  }

  // 3) Fotos en cuadrícula de 2 columnas
  if (conFoto.length) {
    if (y > PAGE_H - M - 240) hoja('TRABAJO REALIZADO - Fotos'); else seccion('Fotos del trabajo');
    if (y === M + ENC_H + 12) seccion('Fotos del trabajo');
    const GAP = 12, CW = (ANCHO - GAP) / 2, FH = 170, PAD = 6;
    const medirTarjeta = (a) => {
      const wT = CW - 2 * PAD;
      const titulo = limpiarTexto(a.t || 'Avance');
      const meta = [quien(a), cuando(a), a.foto_de ? 'Foto ' + a.foto_n + ' de ' + a.foto_de : ''].filter(Boolean).join(' - ');
      const com = a.txt ? 'Comentario: ' + limpiarTexto(a.txt) : '';
      doc.font('Helvetica-Bold').fontSize(9);
      const hT = doc.heightOfString(titulo, { width: wT });
      doc.font('Helvetica').fontSize(7.5);
      const hM = meta ? doc.heightOfString(meta, { width: wT }) : 0;
      doc.font('Helvetica-Oblique').fontSize(8.5);
      const hC = com ? doc.heightOfString(com, { width: wT }) : 0;
      return { titulo, meta, com, wT, hT, hM, hC, alto: PAD + FH + 6 + hT + 2 + hM + (hC ? 4 + hC : 0) + PAD };
    };
    const dibujar = (a, m, x, y0) => {
      doc.roundedRect(x, y0, CW, m.alto, 5).lineWidth(0.7).strokeColor('#cfd4da').stroke();
      const fx = x + PAD, fy = y0 + PAD;
      const buf = bufferDeBase64(a.foto) || bufferDeBase64(a.videoThumb);
      doc.rect(fx, fy, m.wT, FH).fill('#f2f4f7');
      if (buf) { try { doc.image(buf, fx, fy, { fit: [m.wT, FH], align: 'center', valign: 'center' }); } catch (e) {} }
      else if (a.video) doc.fillColor('#666').font('Helvetica').fontSize(9).text('Video - ver desde la app', fx, fy + FH / 2 - 5, { width: m.wT, align: 'center' });
      else doc.fillColor('#999').font('Helvetica').fontSize(7).text('(foto no disponible)', fx, fy + FH / 2 - 4, { width: m.wT, align: 'center' });
      let ty = fy + FH + 6;
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(m.titulo, fx, ty, { width: m.wT }); ty += m.hT + 2;
      if (m.meta) { doc.fillColor('#666').font('Helvetica').fontSize(7.5).text(m.meta, fx, ty, { width: m.wT }); ty += m.hM; }
      if (m.com) { doc.fillColor('#1f2937').font('Helvetica-Oblique').fontSize(8.5).text(m.com, fx, ty + 4, { width: m.wT }); }
      doc.fillColor('#111');
    };
    for (let k = 0; k < conFoto.length; k += 2) {
      const par = [conFoto[k], conFoto[k + 1]].filter(Boolean);
      const ms = par.map(medirTarjeta);
      const alto = Math.max(...ms.map((m) => m.alto));
      if (y + alto > PAGE_H - M) { hoja('TRABAJO REALIZADO - Fotos'); }
      par.forEach((a, c) => dibujar(a, { ...ms[c], alto }, M + c * (CW + GAP), y));
      y += alto + 10;
    }
  }
}

function generarActaPDF(o) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      dibujarActa(doc, o);
      doc.end();
    } catch (e) { reject(e); }
  });
}

function generarTrabajoPDF(o) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      dibujarActa(doc, o);
      dibujarBitacora(doc, o.avances || [], o.orden, o.vehiculo);
      doc.end();
    } catch (e) { reject(e); }
  });
}

module.exports = { generarActaPDF, generarTrabajoPDF };
