// Genera el ACTA DE INSPECCIÓN, RECEPCIÓN Y ENTREGA DE VEHÍCULO en HTML.
// Mismo formato para web y apps. Muestra SOLO las vistas del vehículo marcadas.

const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Rutas de las imágenes del carro (las mismas que usa la recepción)
const CAR_VIEWS = {
  sup: { img: 'car-sup.png', label: 'Superior' },
  front: { img: 'car-front.png', label: 'Frontal' },
  post: { img: 'car-post.png', label: 'Posterior' },
  izq: { img: 'car-izq.png', label: 'Lateral Izquierdo' },
  der: { img: 'car-izq.png', label: 'Lateral Derecho' }, // se espeja por CSS
};
const LADO_KEY = { 'Superior': 'sup', 'Frontal': 'front', 'Posterior': 'post', 'Lat. Izq.': 'izq', 'Lateral Izquierdo': 'izq', 'Lat. Der.': 'der', 'Lateral Derecho': 'der' };

function checkbox(marcado) {
  return `<span style="display:inline-block;width:11px;height:11px;border:1.3px solid #333;border-radius:2px;vertical-align:middle;text-align:center;line-height:10px;font-size:9px;margin-right:4px">${marcado ? '✔' : ''}</span>`;
}

// data: { taller, cliente, tecnico, vehiculo, recepcion, damages, lados, servicios, baseUrl }
// Distintivo de marca: color propio para cada fabricante (no usa logos registrados)
const COLOR_MARCA = {
  toyota: '#EB0A1E', kia: '#05141F', hyundai: '#002C5F', ford: '#003478', chevrolet: '#D1A650',
  nissan: '#C3002F', honda: '#CC0000', mazda: '#101010', volkswagen: '#001E50', renault: '#FFCC33',
  peugeot: '#00615F', fiat: '#941E32', jeep: '#0B4C34', mitsubishi: '#E60012', suzuki: '#E30613',
  bmw: '#0066B1', mercedes: '#00ADEF', audi: '#BB0A30', dodge: '#B5121B', chery: '#C8102E',
  byd: '#003E7E', jac: '#0072BC', great: '#C8102E', changan: '#004B87', geely: '#0B2C5F',
  encava: '#0057A6', iveco: '#003B7E', mack: '#B4975A', volvo: '#003057', scania: '#041E42',
};
function marcaDe(veh) {
  const t = String(veh.marca || veh.model || '').trim();
  return t.split(/[\s/·-]+/)[0] || '';
}
function colorMarca(nombre) {
  const k = String(nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const m in COLOR_MARCA) if (k.startsWith(m) || k === m) return COLOR_MARCA[m];
  // color estable derivado del nombre para marcas no listadas
  let h = 0; for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 360;
  return 'hsl(' + h + ',55%,32%)';
}
function badgeMarca(veh) {
  const nombre = marcaDe(veh);
  if (!nombre) return '';
  const col = colorMarca(nombre);
  const ini = nombre.slice(0, 2).toUpperCase();
  return `<span style="display:inline-flex;align-items:center;gap:5px;vertical-align:middle">
    <span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:${col};color:#fff;font-size:8.5px;font-weight:bold;letter-spacing:-.3px">${esc(ini)}</span>
    <b style="color:${col}">${esc(nombre.toUpperCase())}</b></span>`;
}

// Mismos colores que la app y la web: grave=rojo, moderado=naranja, leve=azul
const COLOR_SEV = { grave: '#DC2626', mod: '#D97706', moderado: '#D97706', leve: '#2563EB' };

function generarActaHTML(o = {}) {
  const taller = o.taller || {};
  const cli = o.cliente || {};
  const veh = o.vehiculo || {};
  const r = o.recepcion || {};
  const damages = o.damages || [];
  const baseUrl = o.baseUrl || '';
  const mon = o.moneda || 'Bs.';
  const pago = o.pago || null;

  // Vistas seleccionadas: SOLO las que tienen daño marcado (o las indicadas en r.lados)
  const seleccion = new Set();
  (o.lados || r.lados || []).forEach((l) => { const k = LADO_KEY[l] || l; if (CAR_VIEWS[k]) seleccion.add(k); });
  damages.forEach((d) => { const k = LADO_KEY[d.lado] || d.lado; if (CAR_VIEWS[k]) seleccion.add(k); });
  const vistas = [...seleccion];

  // Accesorios: SOLO los que el usuario marcó (no la lista completa)
  const accMarcados = (r.accesorios || []);
  const docsMarcados = (r.documentos || []);

  const combN = { 'E': 0, 'Vacío': 0, 'Vacio': 0, '⅛': 12.5, '¼': 25, '⅜': 37.5, '½': 50, '⅝': 62.5, '¾': 75, '⅞': 87.5, '1/4': 25, '1/2': 50, '3/4': 75, 'F': 100, 'Lleno': 100 };
  const combPct = combN[r.combustible] != null ? combN[r.combustible] : 50;

  // Servicios: solo el trabajo seleccionado (más los adicionales si los hay)
  const servicios = (o.servicios && o.servicios.length) ? o.servicios : [{ desc: r.trabajo || r.motivo || '', precio: o.precio || '' }];

  // Vistas angostas (superior/frontal/posterior) van en una fila de hasta 3; las
  // vistas laterales (más anchas, todo el perfil del carro) van en su propia fila de
  // hasta 2 — así cada una puede ser más grande y aun así todo cabe en una sola hoja.
  const FILA_ANGOSTA = ['sup', 'front', 'post'];
  const FILA_ANCHA = ['izq', 'der'];

  function pintarCaja(k, alto) {
    const v = CAR_VIEWS[k];
    const mirror = k === 'der' ? 'transform:scaleX(-1);' : '';
    const dañosVista = damages.filter((d) => (LADO_KEY[d.lado] || d.lado) === k);
    const pins = dañosVista.map((d, i) => {
      const left = (d.x != null ? d.x : 50) + '%';
      const top = (d.y != null ? d.y : 50) + '%';
      const col = COLOR_SEV[d.sev] || COLOR_SEV.leve;
      return `<span class="pin" style="left:${left};top:${top};transform:translate(-50%,-50%);background:${col}">${d.n || i + 1}</span>`;
    }).join('');
    return `<div class="carbox no-split">
      <div class="carlbl">${esc(v.label)}</div>
      <div class="carimg">${baseUrl ? `<img src="${baseUrl}/img/${v.img}" style="${mirror}max-width:100%;max-height:${alto}px"/>` : `<div style="color:#999;padding:20px">${esc(v.label)}</div>`}
        <div class="pins">${pins}</div></div>
    </div>`;
  }

  const filaAngosta = vistas.filter((k) => FILA_ANGOSTA.includes(k));
  const filaAncha = vistas.filter((k) => FILA_ANCHA.includes(k));
  const vistaImgs = [
    filaAngosta.length ? `<div class="cars cars-3">${filaAngosta.map((k) => pintarCaja(k, 115)).join('')}</div>` : '',
    filaAncha.length ? `<div class="cars cars-2">${filaAncha.map((k) => pintarCaja(k, 115)).join('')}</div>` : '',
  ].join('');

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Acta de Inspección — ${esc(veh.plate || '')}</title>
<style>
  * { box-sizing: border-box; }
  @page { size: A4; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; margin: 0; padding: 14px; font-size: 12px; background: #fff; word-wrap: break-word; overflow-wrap: break-word; }
  .sheet { max-width: 780px; margin: 0 auto; border: 2px solid #111; }
  .head { display: flex; border-bottom: 2px solid #111; }
  .brand { padding: 12px 14px; border-right: 2px solid #111; min-width: 190px; }
  .brand h1 { margin: 0; font-size: 20px; letter-spacing: .5px; }
  .brand .sub { font-size: 9px; color: #555; letter-spacing: 1px; }
  .brand .sub2 { font-size: 9px; color: #666; margin-top: 1px; }
  .titlebox { flex: 1; display: flex; flex-direction: column; }
  .titlebox .t { flex: 1; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 15px; text-align: center; padding: 8px; }
  .meta { display: flex; border-top: 1.5px solid #111; }
  .meta > div { flex: 1; padding: 5px 8px; border-right: 1px solid #111; font-size: 10px; }
  .meta > div:last-child { border-right: 0; }
  .meta b { display: block; font-size: 9px; color: #444; }
  .row { display: flex; border-bottom: 1.5px solid #111; }
  .col { flex: 1; padding: 8px 10px; border-right: 1.5px solid #111; }
  .col:last-child { border-right: 0; }
  .col h3 { margin: 0 0 6px; font-size: 12px; background: #111; color: #fff; padding: 3px 7px; display: inline-block; }
  .fld { font-size: 11px; padding: 2px 0; border-bottom: 1px dotted #999; margin-bottom: 3px; }
  .fld span { color: #555; }
  .cars { display: block; padding: 5px 6px; font-size: 0; text-align: center; }
  .cars:first-of-type { padding-bottom: 2px; }
  .cars-3 .carbox { display: inline-block; vertical-align: top; width: calc(33.333% - 10.5px); margin: 0 5px; }
  .cars-2 .carbox { display: inline-block; vertical-align: top; width: calc(50% - 10.5px); margin: 0 5px; }
  .carbox { font-size: 12px; border: 1px solid #ccc; border-radius: 6px; padding: 4px; text-align: center; background: #fbfbfb; box-sizing: border-box; overflow: hidden; page-break-inside: avoid; break-inside: avoid; }
  .carlbl { font-size: 9px; font-weight: bold; color: #666; letter-spacing: 1px; margin-bottom: 4px; }
  .carimg { position: relative; display: block; }
  .carimg img { display: block; margin: 0 auto; }
  .pins { position: absolute; inset: 0; }
  .pin { position: absolute; background: #2563EB; color: #fff; border-radius: 50%; width: 16px; height: 16px; font-size: 9px; line-height: 16px; text-align: center; font-weight: bold; }
  .acc { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 14px; font-size: 10px; padding: 8px 10px; }
  .acc .item { display: flex; justify-content: space-between; border-bottom: 1px dotted #ccc; padding: 1px 0; }
  .sino { white-space: nowrap; }
  .serv table { width: 100%; border-collapse: collapse; font-size: 11px; }
  .serv td, .serv th { border: 1px solid #999; padding: 4px 6px; }
  .fuel { text-align: center; font-size: 10px; }
  .cond { font-size: 8px; color: #444; padding: 6px 10px; line-height: 1.25; border-top: 1.5px solid #111; }
  .firma { border-top: 1px solid #333; margin-top: 6px; padding-top: 3px; text-align: center; font-size: 9px; }
  .firmaimg { min-height: 52px; text-align:center; overflow:visible; }
  .firmaimg img, .firmaimg svg { vertical-align:bottom; }
  .no-split { page-break-inside: avoid; break-inside: avoid; }
  @page { size: A4; margin: 0; }
  @media print { .noprint { display: none; } body { padding: 0; } }
  .toolbar { max-width: 780px; margin: 0 auto 10px; display: flex; gap: 8px; }
  .toolbar button { flex: 1; padding: 12px; border: 0; border-radius: 10px; font-weight: bold; font-size: 14px; cursor: pointer; }
  .btnPrint { background: #F5B700; color: #16191d; }
</style></head>
<body>
  <!--TOOLBAR_START--><div class="toolbar noprint">
    <button class="btnPrint" onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
  </div><!--TOOLBAR_END-->
  <div class="sheet">
    <div class="head">
      <div class="brand">
        ${taller.logo ? `<img src="${esc(taller.logo)}" style="max-height:${Math.min(56, Math.round(44*((taller.logo_tam||100)/100)))}px;max-width:${Math.min(180, Math.round(170*((taller.logo_tam||100)/100)))}px;margin-bottom:4px"/>` : ''}
        <h1>${esc(taller.nombre || 'TallerOS')}</h1>
        <div class="sub">${esc(taller.rubro || 'TALLER AUTOMOTRIZ')}</div>
        ${taller.telefono ? `<div class="sub2">Tel: ${esc(taller.telefono)}</div>` : ''}
        ${taller.direccion ? `<div class="sub2">${esc(taller.direccion)}</div>` : ''}
        ${taller.rif ? `<div class="sub2">RIF: ${esc(taller.rif)}</div>` : ''}
      </div>
      <div class="titlebox">
        <div class="t">ACTA DE INSPECCIÓN, RECEPCIÓN Y<br/>ENTREGA DE VEHÍCULO</div>
        <div class="meta">
          <div><b>FECHA</b>${esc(r.fecha || '')}</div>
          <div><b>HORA</b>${esc(r.hora || '')}</div>
          <div><b>LOCAL</b>${esc(taller.nombre || '')}</div>
          <div><b>N° ORDEN</b>${esc(o.orden || veh.id || '')}</div>
        </div>
      </div>
    </div>

    ${r.editada ? `<div style="background:#fff3cd;color:#7a5c00;padding:6px 12px;font-size:10.5px;font-weight:bold;border-bottom:1.5px solid #111">✎ ACTA EDITADA — última modificación: ${esc(r.editadaFecha || '')}</div>` : ''}

    <div class="row no-split">
      <div class="col">
        <h3>Datos del Cliente</h3>
        <div class="fld"><span>Nombre:</span> ${esc(cli.n || cli.nombre || '')}</div>
        <div class="fld"><span>${esc(cli.tipoDoc || 'Documento')}:</span> ${esc(cli.doc || '')}</div>
        <div class="fld"><span>Celular / WhatsApp:</span> ${esc(cli.tel || '')}</div>
        <div class="fld"><span>Email:</span> ${esc(cli.correo || '')}</div>
      </div>
      <div class="col">
        <h3>Datos del Vehículo</h3>
        <div class="fld"><span>Marca / Modelo:</span> ${esc(veh.model || '')}</div>
        <div class="fld"><span>Placa:</span> ${esc(veh.plate || '')}</div>
        ${veh.vin ? `<div class="fld"><span>VIN:</span> ${esc(veh.vin)}</div>` : ''}
        <div class="fld"><span>Tipo:</span> ${esc(r.tipoVeh || veh.tipoVeh || '')} &nbsp; <span>Color:</span> ${esc(r.color || veh.color || '')}</div>
        <div class="fld"><span>Kilometraje:</span> ${esc(r.km || '')}</div>
      </div>
    </div>

    <div class="row no-split">
      <div class="col" style="flex:1.3">
        <h3>Accesorios recibidos</h3>
        ${accMarcados.length ? `<div class="acc">
          ${accMarcados.map((a) => `<div class="item"><span>${checkbox(true)} ${esc(a)}</span></div>`).join('')}
        </div>` : `<div style="padding:6px 10px;color:#888;font-size:11px">Ninguno marcado.</div>`}
        <h3 style="margin-top:10px">Documentos entregados</h3>
        ${docsMarcados.length ? `<div class="acc">
          ${docsMarcados.map((a) => `<div class="item"><span>${checkbox(true)} ${esc(a)}</span></div>`).join('')}
        </div>` : `<div style="padding:6px 10px;color:#888;font-size:11px">Ninguno marcado.</div>`}
      </div>
      <div class="col fuel" style="max-width:150px">
        <h3>Combustible</h3>
        <div style="margin-top:8px;font-size:20px;font-weight:bold">${esc(r.combustible || '½')}</div>
        <div style="height:7px;background:#eee;border-radius:4px;margin-top:6px;overflow:hidden"><div style="height:7px;width:${combPct}%;background:#F5B700"></div></div>
        <div style="display:flex;justify-content:space-between;font-size:9px;margin-top:2px"><span>E</span><span>F</span></div>
        ${r.prioridad ? `<div style="margin-top:8px"><b>Prioridad</b><br/>${esc(r.prioridad)}</div>` : ''}
        ${r.bateria ? (() => {
          const coloresMap = { negro: '#26282b', gris: '#5b5f66', azul: '#1e4d8f', rojo: '#8f1e1e', verde: '#1e6b3a', blanco: '#d8dadd', amarillo: '#c9a227', plateado: '#9aa0a6', plata: '#9aa0a6' };
          const colorTxt = (r.bateriaColor || '').toLowerCase().trim();
          const bodyColor = coloresMap[colorTxt] || '#2b2d31';
          const textColor = ['#d8dadd', '#9aa0a6', '#c9a227'].includes(bodyColor) ? '#111' : '#fff';
          // Batería dibujada con divs/CSS (no SVG) — html2canvas (usado al compartir por
          // WhatsApp desde el dashboard web) no captura bien los SVG, así que esto se ve
          // idéntico pero es 100% compatible con esa captura además del navegador normal.
          return `<div style="margin-top:8px;padding-top:6px;border-top:1.5px solid #111;text-align:center">
          <b>🔋 Batería</b>${r.bateriaMarca ? ': ' + esc(r.bateriaMarca) : ''}
          <div style="width:76px;margin:6px auto 0;position:relative">
            <div style="display:flex;justify-content:space-between;padding:0 14px">
              <div style="width:10px;height:8px;background:#8a8d91;border-radius:2px 2px 0 0"></div>
              <div style="width:10px;height:8px;background:#8a8d91;border-radius:2px 2px 0 0"></div>
            </div>
            <div style="width:76px;height:40px;background:${bodyColor};border:1.5px solid #111;border-radius:5px;position:relative;box-sizing:border-box">
              <span style="position:absolute;left:6px;top:3px;font-size:11px;font-weight:bold;color:#16a34a;font-family:Arial,Helvetica,sans-serif">+</span>
              <span style="position:absolute;right:6px;top:2px;font-size:13px;font-weight:bold;color:#dc2626;font-family:Arial,Helvetica,sans-serif">−</span>
              <span style="position:absolute;left:0;right:0;bottom:6px;text-align:center;font-size:11px;font-weight:bold;color:${textColor};font-family:Arial,Helvetica,sans-serif">${r.bateriaAmperaje ? esc(r.bateriaAmperaje) + 'A' : ''}</span>
            </div>
          </div>
          ${r.bateriaObs ? `<div style="font-size:8.5px;color:#444;margin-top:3px;word-wrap:break-word;overflow-wrap:break-word;word-break:break-word;text-align:left">${esc(r.bateriaObs)}</div>` : ''}
          </div>`;
        })() : ''}
      </div>
    </div>

    ${vistas.length ? `<div style="border-bottom:1.5px solid #111"><div style="background:#111;color:#fff;padding:3px 10px;font-size:11px;font-weight:bold">Inspección visual — vistas registradas</div>
      <div>${vistaImgs}</div>
      ${damages.length ? `<div style="padding:8px 12px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
          <b style="font-size:11px">Daños registrados (${damages.length}):</b>
          <div style="font-size:9.5px;display:flex;gap:10px;align-items:center">
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_SEV.leve};vertical-align:middle"></span> Leve</span>
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_SEV.mod};vertical-align:middle"></span> Moderado</span>
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLOR_SEV.grave};vertical-align:middle"></span> Grave</span>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;font-size:10.5px;margin-top:5px">${damages.map((d) => {
          const c = COLOR_SEV[d.sev] || COLOR_SEV.leve;
          return `<div><span style="color:${c}">●</span> <b>#${d.n}</b> ${esc(d.tipo || 'Daño')} — ${esc(d.lado || '')} <span style="color:${c};font-weight:bold">(${esc(d.sev === 'grave' ? 'Grave' : d.sev === 'mod' ? 'Moderado' : 'Leve')})</span></div>`;
        }).join('')}</div></div>` : ''}
      </div>` : ''}

    <div class="row serv no-split">
      <div class="col">
        <h3>Servicios Solicitados</h3>
        <table><tr><th>Descripción</th><th style="width:90px">Precio</th></tr>
        ${servicios.map((sv) => `<tr><td>${esc(sv.desc || '')}</td><td>${sv.precio ? esc(mon) + ' ' + esc(sv.precio) : ''}</td></tr>`).join('')}
        ${Array(Math.max(0, 2 - servicios.length)).fill('<tr><td>&nbsp;</td><td></td></tr>').join('')}
        </table>
        ${pago ? `<table style="margin-top:6px">
          <tr><td style="text-align:right"><b>Total</b></td><td style="width:110px"><b>${esc(mon)} ${Number(pago.total).toLocaleString('es-VE')}</b></td></tr>
          <tr><td style="text-align:right;color:#16A34A">Pagado</td><td style="color:#16A34A">${esc(mon)} ${Number(pago.pagado).toLocaleString('es-VE')}</td></tr>
          ${pago.saldo > 0 ? `<tr><td style="text-align:right;color:#D97706"><b>Saldo pendiente</b></td><td style="color:#D97706"><b>${esc(mon)} ${Number(pago.saldo).toLocaleString('es-VE')}</b></td></tr>` : `<tr><td style="text-align:right;color:#16A34A"><b>Estado</b></td><td style="color:#16A34A"><b>PAGADO ✓</b></td></tr>`}
        </table>` : ''}
      </div>
      <div class="col">
        <h3>Autorización</h3>
        <div style="font-size:9.5px;line-height:1.4">Estoy de acuerdo con las condiciones de servicio y autorizo la reparación con el material necesario, y concedo permiso para operar la unidad con fines de inspección y prueba.</div>
        <div style="display:flex;gap:14px;margin-top:4px">
          <div style="flex:1">
            ${r.firmaCliImg ? `<div class="firmaimg no-split"><img src="${esc(r.firmaCliImg)}" width="170" height="50" style="display:block;object-fit:contain"/></div>` : (r.firmaCli ? `<div class="firmaimg no-split">${firmaSVG(r.firmaCli)}</div>` : '<div class="firmaimg no-split"></div>')}
            <div class="firma">Firma del Cliente</div>
          </div>
          <div style="flex:1">
            ${r.firmaRecImg ? `<div class="firmaimg no-split"><img src="${esc(r.firmaRecImg)}" width="170" height="50" style="display:block;object-fit:contain"/></div>` : (r.firmaRec ? `<div class="firmaimg no-split">${firmaSVG(r.firmaRec)}</div>` : '<div class="firmaimg no-split"></div>')}
            <div class="firma">Firma del Recepcionista</div>
          </div>
        </div>
      </div>
    </div>

    ${r.cotizacionId ? `<div style="padding:8px 10px;border-bottom:1.5px solid #111;background:#eef8f0">
      <b>💰 Cobre por cotización P-${String(r.cotizacionNum || 0).padStart(6, '0')}</b> — Monto: ${esc(mon || 'Bs.')} ${Number(r.montoCotizacion || 0).toLocaleString('es-VE')}
      ${(r.cotizacionItems && r.cotizacionItems.length) ? `<div style="margin-top:6px;font-size:9.5px"><b>Servicios y repuestos de la cotización:</b><br/>${r.cotizacionItems.map((it) => `${it.tipo === 'repuesto' ? '🔩' : '🔧'} ${esc(it.n || '')}${it.p ? ' — ' + esc(mon || 'Bs.') + ' ' + Number(it.p).toLocaleString('es-VE') : ''}`).join('<br/>')}</div>` : ''}
      ${pago ? `<div style="margin-top:4px"><b>TOTAL GENERAL (servicio + cotización): ${esc(mon || 'Bs.')} ${(Number(pago.total || 0) + Number(r.montoCotizacion || 0)).toLocaleString('es-VE')}</b></div>` : ''}
    </div>` : ''}
    <div class="no-split acta-flex">
      ${r.obs && r.obs !== '—' ? `<div style="padding:6px 10px;border-bottom:1.5px solid #111;word-wrap:break-word;overflow-wrap:break-word;word-break:break-word;font-size:10.5px;line-height:1.35"><b>Observaciones:</b> ${esc(r.obs)}</div>` : ''}

      <div class="cond">
        <b>Condiciones del Servicio:</b><br/>
        ${taller.condiciones ? esc(taller.condiciones).replace(/\n/g, '<br/>') : `1) Si el vehículo no se recoge una vez terminado el trabajo, se cobrará resguardo por día.
        2) Es necesario liquidar el 100% del servicio para entregar la unidad.
        3) En caso de requerir servicio adicional, el cliente será notificado antes de realizarlo.
        4) El taller no se responsabiliza por objetos de valor no reportados al momento de la recepción.`}
      </div>
      ${taller.pie ? `<div style="text-align:center;font-size:9px;color:#666;padding:6px;border-top:1px solid #ccc">${esc(taller.pie).replace(/\n/g, '<br/>')}</div>` : ''}
    </div>
  </div>
</body></html>`;
}

// Convierte los trazos de firma (paths) a un SVG — confiable en todos los motores
// (navegador, impresión nativa de la app, etc.) porque no depende de que se ejecute
// ningún script antes de capturar la página.
function firmaSVG(trazos) {
  if (!Array.isArray(trazos) || !trazos.length) return '';
  // Calcula el área real de la firma para que no se corte
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  trazos.forEach((p) => {
    const nums = String(p).match(/-?\d+(\.\d+)?/g) || [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = parseFloat(nums[i]), y = parseFloat(nums[i + 1]);
      if (isNaN(x) || isNaN(y)) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  });
  let vb = '0 0 300 120';
  if (isFinite(minX) && isFinite(minY) && isFinite(maxX) && isFinite(maxY)) {
    const m = 8;
    const w = Math.max(20, maxX - minX + m * 2), h = Math.max(20, maxY - minY + m * 2);
    // Si el trazo tiene curvas/arcos con más números por comando (no solo x,y), el
    // cálculo de arriba puede salir disparatado (un área gigante o rarísima) y dejar
    // la firma invisible. Si pasa eso, mejor usamos el tamaño por defecto que
    // mostrar algo roto.
    if (isFinite(w) && isFinite(h) && w > 0 && h > 0 && w < 5000 && h < 5000) {
      vb = `${minX - m} ${minY - m} ${w} ${h}`;
    }
  }
  const paths = trazos.map((p) => `<path d="${esc(p)}" stroke="#16191d" stroke-width="2" fill="none" stroke-linecap="round"/>`).join('');
  const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="170" height="50" preserveAspectRatio="xMidYMid meet">${paths}</svg>`;
  // La envolvemos como <img> (imagen embebida en base64) en vez de dejar el <svg>
  // "suelto" en el HTML — html2canvas (usado al compartir por WhatsApp desde el
  // dashboard web) no captura bien el SVG en línea, pero sí una imagen normal.
  const svgBase64 = Buffer.from(svgMarkup, 'utf-8').toString('base64');
  return `<img src="data:image/svg+xml;base64,${svgBase64}" style="display:block;max-width:170px;max-height:50px;width:auto;height:auto;object-fit:contain"/>`;
}

// Informe de TRABAJO REALIZADO: ficha de recepción + todas las fotos y avances del técnico
function generarTrabajoHTML(o = {}) {
  const acta = generarActaHTML(o); // reusa el acta completa
  const avances = o.avances || [];

  const { fmtFH, porcentajeDe } = require('./fechas');
  const cuando = (a) => (a.at ? fmtFH(a.at) : (a.ago || ''));
  const lista = avances.filter(Boolean);
  const conFoto = lista.filter((a) => a.foto || a.video);
  const pasos = lista.filter((a) => porcentajeDe(a) != null);
  const textoSolo = lista.filter((a) => !(a.foto || a.video) && porcentajeDe(a) == null && a.type !== 'recep');

  // 1) Evolución del avance: una sola línea con los porcentajes
  const evolucion = pasos.length ? `
      <div class="sec-t">Evolución del avance</div>
      <div class="evo">${pasos.map((a) => `<div class="chip"><b>${porcentajeDe(a)}%</b><span>${esc(cuando(a))}</span></div>`).join('<div class="flecha">›</div>')}</div>` : '';

  // 2) Registro de movimientos: tabla compacta
  const tabla = textoSolo.length ? `
      <div class="sec-t">Registro de movimientos</div>
      <table class="mov"><thead><tr><th style="width:24%">Fecha y hora</th><th style="width:22%">Quién</th><th>Detalle</th></tr></thead><tbody>
        ${textoSolo.map((a) => `<tr class="no-split"><td>${esc(cuando(a))}</td><td>${esc(a.m || '')}</td><td>${esc(a.t || 'Avance')}</td></tr>`).join('')}
      </tbody></table>` : '';

  const resumen = (evolucion || tabla) ? `
    <div class="sheet" style="margin-top:16px;page-break-before:always;break-before:page">
      <div class="bit-head">TRABAJO REALIZADO — Resumen</div>
      <div style="padding:12px">${evolucion}${tabla}</div>
    </div>` : '';

  // 3) Fotos: cuadrícula de 2 columnas; cada foto con fecha, quién la tomó, el avance y su comentario
  const tarjeta = (a) => `
        <div class="foto-card no-split">
          ${a.foto ? `<img src="${esc(a.foto)}" class="bit-foto"/>` : (a.videoThumb ? `<img src="${esc(a.videoThumb)}" class="bit-foto"/>` : '<div class="bit-foto"></div>')}
          <div class="bit-t">${esc(a.t || 'Avance')}</div>
          <div class="bit-m">${esc(a.m || '')}${cuando(a) ? ' · ' + esc(cuando(a)) : ''}${a.foto_de ? ' · Foto ' + a.foto_n + ' de ' + a.foto_de : ''}</div>
          ${a.txt ? `<div class="bit-c">💬 ${esc(a.txt)}</div>` : ''}
          ${a.video ? `<div class="bit-m">🎥 Video — <a href="${esc(a.video)}">ver aquí</a></div>` : ''}
        </div>`;
  const hojasFotos = conFoto.length ? `
    <div class="sheet" style="margin-top:16px;page-break-before:always;break-before:page">
      <div class="bit-head">TRABAJO REALIZADO — Fotos</div>
      <div class="foto-grid">${conFoto.map(tarjeta).join('')}</div>
    </div>` : '';

  const sinNada = (!textoSolo.length && !conFoto.length) ? `
    <div class="sheet" style="margin-top:16px;page-break-before:always;break-before:page">
      <div class="bit-head">TRABAJO REALIZADO — Bitácora del técnico</div>
      <div style="padding:12px;color:#888">Sin avances registrados.</div>
    </div>` : '';

  const extra = `
    ${resumen}${hojasFotos}${sinNada}
    <style>
      .bit-head { background:#111; color:#fff; padding:8px 12px; font-weight:bold; font-size:13px; }
      .bit { border-left: 3px solid #F5B700; padding: 8px 12px; margin-bottom: 12px; background: #fafafa; }
      .bit-t { font-weight: bold; font-size: 13px; }
      .bit-m { color: #666; font-size: 11px; margin-top: 2px; word-wrap: break-word; overflow-wrap: break-word; }
      .sec-t { font-weight:bold; font-size:13px; border-bottom:2px solid #F5B700; padding-bottom:3px; margin:6px 0 10px; }
      .evo { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:14px; }
      .chip { border:1.5px solid #F5B700; background:#fff8e1; border-radius:8px; padding:5px 10px; text-align:center; min-width:92px; }
      .chip b { display:block; font-size:15px; } .chip span { font-size:9px; color:#666; }
      .flecha { color:#F5B700; font-weight:bold; font-size:18px; }
      table.mov { width:100%; border-collapse:collapse; font-size:11px; margin-bottom:12px; }
      table.mov th { background:#111; color:#fff; text-align:left; padding:5px 7px; }
      table.mov td { padding:5px 7px; vertical-align:top; border-bottom:1px solid #e5e7eb; }
      table.mov tr:nth-child(even) td { background:#f6f7f9; }
      .foto-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; padding:12px; }
      .foto-card { border:1px solid #cfd4da; border-radius:6px; padding:6px; }
      .bit-foto { display:block; width:100%; height:200px; object-fit:contain; background:#f2f4f7; border-radius:4px; margin-bottom:6px; }
      .bit-c { font-style:italic; font-size:11.5px; margin-top:4px; color:#1f2937; }
    </style>`;

  // Insertar la bitácora antes de cerrar el body
  return acta.replace('</body>', extra + '</body>');
}

// ===================== COTIZACIÓN =====================
// Genera el PDF de cotización con formato tipo "presupuesto": datos cliente/vehículo,
// tabla de SERVICIOS y REPUESTOS con código/descripción/detalle/cant/precio/subtotal,
// observaciones, resumen (subtotales + descuento + total) y firmas.
function generarCotizacionHTML(o = {}) {
  const taller = o.taller || {};
  const cli = o.cliente || {};
  const veh = o.vehiculo || {};
  const cot = o.cot || {};
  const mon = o.moneda || 'Bs.';
  const items = cot.items || [];
  const servicios = items.filter((it) => (it.tipo || 'servicio') !== 'repuesto');
  const repuestos = items.filter((it) => it.tipo === 'repuesto');
  const subServ = servicios.reduce((a, it) => a + (+it.p || 0) * (+it.cant || 1), 0);
  const subRep = repuestos.reduce((a, it) => a + (+it.p || 0) * (+it.cant || 1), 0);
  const descuento = +cot.descuento || 0;
  const total = Math.max(0, subServ + subRep - descuento);
  const numTxt = cot.num ? 'P-' + String(cot.num).padStart(6, '0') : String(cot.id || '');

  const filaItem = (it, i, pref) => `<tr>
    <td>${esc(pref)}${String(i + 1).padStart(3, '0')}</td>
    <td>${esc(it.n || '')}</td>
    <td>${esc(it.detalle || '')}</td>
    <td style="text-align:center">${esc(it.cant || 1)}</td>
    <td style="text-align:right">${esc(mon)} ${Number(it.p || 0).toLocaleString('es-VE')}</td>
    <td style="text-align:right">${esc(mon)} ${Number((it.p || 0) * (it.cant || 1)).toLocaleString('es-VE')}</td>
  </tr>`;

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Cotización ${esc(numTxt)}</title>
<style>
  * { box-sizing: border-box; }
  @page { size: A4; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; margin: 0; padding: 14px; font-size: 12px; background: #fff; word-wrap: break-word; overflow-wrap: break-word; }
  .sheet { max-width: 780px; margin: 0 auto; border: 2px solid #16406b; border-radius: 6px; overflow: hidden; }
  .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #16406b; padding: 14px 16px; }
  .brand h1 { margin: 0; font-size: 20px; color: #16406b; }
  .brand .sub { font-size: 9px; color: #666; letter-spacing: 1px; }
  .titlebox { text-align: right; }
  .titlebox .t { font-weight: bold; font-size: 17px; color: #16406b; }
  .titlebox .st { font-size: 9.5px; color: #666; }
  .metabox { border: 1px solid #d7dee6; border-radius: 6px; margin-top: 6px; font-size: 10px; }
  .metabox div { padding: 3px 10px; }
  .metabox b { color: #16406b; margin-right: 6px; }
  .row2 { display: flex; gap: 10px; padding: 12px 16px 0; }
  .box { flex: 1; border: 1px solid #d7dee6; border-radius: 8px; overflow: hidden; }
  .box h3 { margin: 0; background: #16406b; color: #fff; font-size: 11px; padding: 6px 10px; }
  .box .fld { font-size: 10.5px; padding: 4px 10px; border-bottom: 1px dotted #e2e6ea; }
  .box .fld:last-child { border-bottom: 0; }
  .box .fld span { color: #667; display: inline-block; min-width: 90px; }
  table.items { width: 100%; border-collapse: collapse; font-size: 10.5px; margin-top: 4px; }
  table.items th { background: #16406b; color: #fff; padding: 5px 6px; text-align: left; }
  table.items td { border-bottom: 1px solid #e2e6ea; padding: 5px 6px; }
  table.items .grp td { background: #eef3f8; font-weight: bold; color: #16406b; }
  .wrap { padding: 12px 16px; }
  .row3 { display: flex; gap: 10px; padding: 0 16px 12px; }
  .obs { flex: 1.3; border: 1px solid #d7dee6; border-radius: 8px; padding: 10px; font-size: 10.5px; color: #444; min-height: 70px; }
  .resumen { flex: 1; border: 1px solid #d7dee6; border-radius: 8px; padding: 10px; font-size: 11px; }
  .resumen div { display: flex; justify-content: space-between; padding: 3px 0; }
  .resumen .tot { border-top: 2px solid #16406b; margin-top: 4px; padding-top: 6px; font-size: 13px; font-weight: bold; color: #16406b; }
  .cond { font-size: 8.5px; color: #444; padding: 10px 16px; line-height: 1.5; border-top: 1.5px solid #16406b; }
  .firmas { display: flex; gap: 30px; padding: 20px 16px 6px; }
  .firmas div { flex: 1; border-top: 1px solid #333; text-align: center; font-size: 9.5px; padding-top: 4px; }
  @media print { .noprint { display: none; } body { padding: 0; } }
  .toolbar { max-width: 780px; margin: 0 auto 10px; display: flex; gap: 8px; }
  .toolbar button { flex: 1; padding: 12px; border: 0; border-radius: 10px; font-weight: bold; font-size: 14px; cursor: pointer; }
  .btnPrint { background: #F5B700; color: #16191d; }
</style></head>
<body>
  <!--TOOLBAR_START--><div class="toolbar noprint">
    <button class="btnPrint" onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
  </div><!--TOOLBAR_END-->
  <div class="sheet">
    <div class="head">
      <div class="brand">
        ${taller.logo ? `<img src="${esc(taller.logo)}" style="max-height:${Math.round(40*((taller.logo_tam||100)/100))}px;max-width:${Math.round(170*((taller.logo_tam||100)/100))}px;margin-bottom:4px"/>` : ''}
        <h1>${esc(taller.nombre || 'TallerOS')}</h1>
        <div class="sub">${esc(taller.rubro || 'TALLER AUTOMOTRIZ')}</div>
      </div>
      <div class="titlebox">
        <div class="t">COTIZACIÓN</div>
        <div class="st">DETALLE DE SERVICIOS Y REPUESTOS</div>
        <div class="metabox">
          <div><b>N° COTIZACIÓN</b>${esc(numTxt)}</div>
          <div><b>FECHA</b>${esc(cot.fecha || '')}</div>
        </div>
      </div>
    </div>

    <div class="row2">
      <div class="box">
        <h3>DATOS DEL CLIENTE</h3>
        <div class="fld"><span>Nombre:</span>${esc(cli.n || cli.nombre || cot.cliente || '')}</div>
        <div class="fld"><span>${esc(cli.tipoDoc || 'Documento')}:</span>${esc(cli.doc || cot.doc || '')}</div>
        <div class="fld"><span>Teléfono / WhatsApp:</span>${esc(cli.tel || cot.tel || '')}</div>
        <div class="fld"><span>Correo:</span>${esc(cli.correo || '')}</div>
        ${cli.dir ? `<div class="fld"><span>Dirección:</span>${esc(cli.dir)}</div>` : ''}
      </div>
      <div class="box">
        <h3>DATOS DEL VEHÍCULO</h3>
        <div class="fld"><span>Vehículo:</span>${esc(veh.model || cot.vehiculo || '—')}</div>
        <div class="fld"><span>Placa:</span>${esc(veh.plate || cot.placa || '—')}</div>
        <div class="fld"><span>Año:</span>${esc(veh.anio || cot.anio || '—')}</div>
        <div class="fld"><span>Color:</span>${esc(veh.color || '—')}</div>
      </div>
    </div>

    <div class="wrap">
      <table class="items">
        <tr><th>Código</th><th>Descripción</th><th>Detalle</th><th style="width:36px">Cant.</th><th style="width:80px">Precio Unit.</th><th style="width:90px">Subtotal</th></tr>
        ${servicios.length ? `<tr class="grp"><td colspan="6">SERVICIOS</td></tr>${servicios.map((it, i) => filaItem(it, i, 'S')).join('')}` : ''}
        ${repuestos.length ? `<tr class="grp"><td colspan="6">REPUESTOS</td></tr>${repuestos.map((it, i) => filaItem(it, i, 'R')).join('')}` : ''}
        ${!items.length ? '<tr><td colspan="6" style="text-align:center;color:#888;padding:14px">Sin ítems.</td></tr>' : ''}
      </table>
    </div>

    <div class="row3">
      <div class="obs"><b style="color:#16406b">OBSERVACIONES</b><br/>${cot.obs ? esc(cot.obs).replace(/\n/g, '<br/>') : 'Cotización sujeta a revisión previa del vehículo.'}</div>
      <div class="resumen">
        <div><span>Subtotal servicios</span><b>${esc(mon)} ${subServ.toLocaleString('es-VE')}</b></div>
        <div><span>Subtotal repuestos</span><b>${esc(mon)} ${subRep.toLocaleString('es-VE')}</b></div>
        <div><span>Descuento</span><b>${esc(mon)} ${descuento.toLocaleString('es-VE')}</b></div>
        <div class="tot"><span>TOTAL</span><span>${esc(mon)} ${total.toLocaleString('es-VE')}</span></div>
      </div>
    </div>

    <div class="cond">
      <b>Condiciones:</b><br/>
      • Este presupuesto tiene una validez de 7 días.<br/>
      • Los precios pueden variar sin previo aviso.<br/>
      • Cualquier servicio adicional será cotizado previamente.
    </div>
    <div class="firmas">
      <div>Firma del Cliente</div>
      <div>Firma del Taller</div>
    </div>
    <div style="text-align:center;font-size:9px;color:#666;padding:8px;border-top:1px solid #e2e6ea">¡Gracias por confiar en ${esc(taller.nombre || 'nosotros')}!</div>
  </div>
</body></html>`;
}

// ===================== RESUMEN DE ESPERA =====================
// Lista simple en PDF de los vehículos que están en espera de recepción/reparación,
// para compartir un resumen rápido del taller (ej. a otro turno o al dueño del taller).
function generarResumenEsperaHTML(o = {}) {
  const taller = o.taller || {};
  const items = o.items || [];
  const STATUS_LABEL = { espera: 'En espera', reprog: 'Reprogramado', rep: 'En proceso', wait: 'Espera de repuesto', term: 'Terminado', ent: 'Entregado' };
  const TITULOS = { espera: 'Vehículos en espera', rep: 'Vehículos en reparación', term: 'Vehículos terminados', todos: 'Todos los vehículos' };
  const titulo = TITULOS[o.estado] || TITULOS.espera;
  const fila = (v) => `<tr>
    <td>${esc(v.model || '')}</td><td>${esc(v.plate || '')}</td><td>${esc(v.owner || '')}</td>
    <td>${esc(v.motivo || '')}</td><td>${esc(STATUS_LABEL[v.status] || 'En espera')}</td>
    <td>${v.ingreso ? esc(new Date(v.ingreso).toLocaleDateString('es-VE')) : '—'}</td><td>${esc(v.dias || 0)} día(s)</td>
  </tr>`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Resumen de vehículos</title>
<style>
  * { box-sizing: border-box; }
  @page { size: A4; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; margin: 0; padding: 16px; font-size: 12px; background: #fff; word-wrap: break-word; overflow-wrap: break-word; }
  .sheet { max-width: 780px; margin: 0 auto; }
  .head { border-bottom: 2px solid #16406b; padding-bottom: 10px; margin-bottom: 14px; }
  .head h1 { margin: 0; font-size: 19px; color: #16406b; }
  .head .sub { font-size: 10px; color: #666; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th { background: #16406b; color: #fff; padding: 6px 8px; text-align: left; }
  td { border-bottom: 1px solid #e2e6ea; padding: 6px 8px; }
  .toolbar { max-width: 780px; margin: 0 auto 10px; }
  .toolbar button { width: 100%; padding: 12px; border: 0; border-radius: 10px; font-weight: bold; font-size: 14px; cursor: pointer; background: #F5B700; color: #16191d; }
  @media print { .noprint { display: none; } body { padding: 0; } }
</style></head>
<body>
  <!--TOOLBAR_START--><div class="toolbar noprint"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div><!--TOOLBAR_END-->
  <div class="sheet">
    <div class="head"><h1>${esc(taller.nombre || 'TallerOS')} — ${titulo}</h1><div class="sub">Generado el ${new Date().toLocaleString('es-VE')} · ${items.length} vehículo(s)</div></div>
    <table><tr><th>Vehículo</th><th>Placa</th><th>Cliente</th><th>Motivo</th><th>Estado</th><th>Fecha de ingreso</th><th>Días en taller</th></tr>
      ${items.length ? items.map(fila).join('') : `<tr><td colspan="7" style="text-align:center;color:#888;padding:14px">No hay vehículos en este estado.</td></tr>`}
    </table>
  </div>
</body></html>`;
}

module.exports = { generarActaHTML, generarTrabajoHTML, generarCotizacionHTML, generarResumenEsperaHTML };
