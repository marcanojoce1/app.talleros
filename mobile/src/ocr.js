import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert, ActivityIndicator, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

// Lectura de documentos con la cámara (OCR en el teléfono, sin internet y sin costo):
//  - 'vehiculo': carnet / certificado de registro del vehículo → placa, serial, marca, modelo, año, color, propietario
//  - 'persona' : cédula / DNI → nombres, apellidos y número de documento
let TE = null;
try { TE = require('expo-text-extractor'); } catch (e) { TE = null; }
let IM = null;
try { IM = require('expo-image-manipulator'); } catch (e) { IM = null; }

const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const N = (t) => sinAcentos(t).toUpperCase().replace(/\s+/g, ' ').trim();
const limpiar = (t) => String(t || '').replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s:.\-]+|[\s:.\-]+$/g, '').trim();
const bonito = (t) => limpiar(t).toLowerCase().replace(/(^|\s)([a-zñáéíóú])/g, (m, a, b) => a + b.toUpperCase());

// Todas las etiquetas que podemos encontrar (sirve para no confundir una etiqueta con un valor)
const ETIQUETAS = ['PLACA', 'SERIAL', 'N.I.V', 'NIV', 'VIN', 'CARROCERIA', 'MOTOR', 'MARCA', 'MODELO', 'ANO', 'COLOR', 'CLASE', 'TIPO', 'USO', 'PROPIETARIO', 'NOMBRES', 'NOMBRE', 'APELLIDOS', 'APELLIDO', 'PRENOMBRES', 'CEDULA', 'C.I', 'DNI', 'FECHA', 'SERVICIO', 'PUESTOS', 'CAPACIDAD', 'PESO', 'VERSION', 'COMBUSTIBLE', 'CILINDROS', 'DOMICILIO', 'DIRECCION', 'NACIONALIDAD', 'SEXO', 'ESTADO'];
const esEtiqueta = (linea) => {
  const n = N(linea).replace(/[:.]/g, '');
  if (n.length > 28) return false;
  return ETIQUETAS.some((e) => { const x = e.replace(/\./g, ''); return n === x || (n.startsWith(x + ' ') && n.length <= x.length + 14); });
};

// Busca el valor de una etiqueta: en la misma línea (después de ":" o espacio) o, si no hay, en la línea siguiente.
function valorDe(lineas, etiquetas, validar) {
  const pats = etiquetas.map((e) => new RegExp('(^|[^A-Z])' + e.replace(/\./g, '\\.?').replace(/ /g, '\\s*') + '(?![A-Z])\\s*[:\\-.]*\\s*(.*)$'));
  for (let i = 0; i < lineas.length; i++) {
    const orig = String(lineas[i]);
    const n = sinAcentos(orig).toUpperCase();      // misma longitud que el original
    for (const p of pats) {
      const m = n.match(p);
      if (!m) continue;
      const resto = limpiar(orig.slice(n.length - (m[2] || '').length));
      if (resto && resto.length >= 2 && !esEtiqueta(resto) && (!validar || validar(resto))) return resto;
      for (let k = i + 1; k <= i + 2 && k < lineas.length; k++) {
        const sig = limpiar(lineas[k]);
        if (!sig || sig.length < 2) continue;
        if (esEtiqueta(sig)) break;
        if (!validar || validar(sig)) return sig;
      }
    }
  }
  return '';
}

const MARCAS = ['HYUNDAI', 'TOYOTA', 'CHEVROLET', 'FORD', 'MITSUBISHI', 'KIA', 'NISSAN', 'HONDA', 'MAZDA', 'RENAULT', 'VOLKSWAGEN', 'SUZUKI', 'JEEP', 'DODGE', 'FIAT', 'PEUGEOT', 'CHERY', 'JAC', 'BMW', 'MERCEDES BENZ', 'MERCEDES', 'ISUZU', 'DAEWOO', 'SUBARU', 'LAND ROVER', 'CHRYSLER', 'AUDI', 'VOLVO', 'GREAT WALL', 'GEELY', 'BYD', 'LIFAN', 'DONGFENG', 'FOTON', 'IVECO', 'MACK', 'HINO', 'YAMAHA', 'BERA', 'EMPIRE', 'SUNRAY', 'SKYGO', 'CITROEN', 'SEAT', 'LEXUS', 'INFINITI', 'RAM', 'GMC', 'BUICK', 'CADILLAC', 'LINCOLN', 'MINI', 'PORSCHE', 'SSANGYONG', 'TATA', 'MG', 'HAVAL', 'CHANGAN', 'JMC', 'KENWORTH', 'FREIGHTLINER', 'INTERNATIONAL', 'MAZDA'];
const COLORES = ['VERDE', 'ROJO', 'AZUL', 'NEGRO', 'BLANCO', 'GRIS', 'PLATA', 'AMARILLO', 'NARANJA', 'MARRON', 'BEIGE', 'DORADO', 'VINOTINTO', 'CELESTE', 'MORADO', 'ROSADO', 'CREMA', 'BRONCE', 'PLATEADO', 'CAFE', 'TURQUESA', 'VIOLETA', 'GRAFITO', 'CHAMPAGNE', 'ARENA'];
const CLASES = ['AUTOMOVIL', 'CAMIONETA', 'CAMION', 'MOTO', 'MOTOCICLETA', 'PARTICULAR', 'SEDAN', 'HATCHBACK', 'COUPE', 'PICK UP', 'PICKUP', 'RUSTICO', 'MINIBUS', 'AUTOBUS', 'REMOLQUE', 'STATION WAGON', 'WAGON', 'SUV', 'TRANSPORTE', 'CARGA', 'PASAJEROS', 'CERTIFICADO', 'CIRCULACION', 'KGS', 'EJES', 'PTOS', 'PUESTOS', 'SERIAL', 'PLACA', 'INTT', 'REPUBLICA', 'VENEZUELA'];
const arreglaVin = (t) => String(t).replace(/[IlÍ]/g, '1').replace(/[OQ]/g, '0');

export function parseVehiculo(lineas, opts = {}) {
  const out = {};
  const L = lineas.map((x) => String(x || '').trim()).filter(Boolean);
  const LN = L.map((x) => N(x));
  const texto = LN.join('\n');

  // ---- Placa (Venezuela AB123CD / ABC12D / 12AB34C, Perú ABC-123) ----
  const pRe = /(?<![A-Z0-9])([A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{2}[A-Z]?|\d{2}[A-Z]{2}\d{2}[A-Z]?|[A-Z0-9]{3}-\d{3})(?![A-Z0-9])/;
  const pLab = valorDe(L, ['PLACA', 'PLACAS'], (v) => pRe.test(N(v).replace(/\s/g, '')));
  const pm = (pLab ? N(pLab).replace(/\s/g, '').match(pRe) : null) || texto.match(pRe);
  if (pm) out.plate = pm[1];

  // ---- VIN / Serial N.I.V. (17 caracteres; sin I, O, Q) ----
  let vin = null;
  const vinLab = valorDe(L, ['SERIAL N.I.V', 'SERIAL NIV', 'N.I.V', 'NIV', 'VIN', 'SERIAL DE CARROCERIA', 'SERIAL CARROCERIA', 'N SERIE', 'NRO SERIE', 'SERIAL'], (v) => /[A-Z0-9]{10,}/i.test(v.replace(/\s/g, '')));
  const cand = [];
  if (vinLab) cand.push(N(vinLab).replace(/[^A-Z0-9]/g, ''));
  LN.forEach((l) => l.split(/[\s:]+/).forEach((tk) => { const t = tk.replace(/[^A-Z0-9]/g, ''); if (t.length >= 16 && t.length <= 18) cand.push(t); }));
  for (const c of cand) { const f = arreglaVin(c); const m = f.match(/[A-HJ-NPR-Z0-9]{17}/); if (m && /\d/.test(m[0]) && /[A-Z]/.test(m[0])) { vin = m[0]; break; } }
  if (!vin && vinLab) vin = N(vinLab).replace(/[^A-Z0-9]/g, '');
  if (vin) out.vin = vin;

  // ---- Cédula del propietario (V08317387) y nombre (línea de arriba) ----
  const ciRe = /(?<![A-Z0-9])([VE])\s*-?\s*(\d{6,9})(?!\d)/;
  let ciIdx = -1;
  LN.forEach((l, i) => { if (ciIdx < 0 && ciRe.test(l) && !/PLACA|SERIAL/.test(l)) ciIdx = i; });
  if (ciIdx >= 0) {
    out.docPropietario = LN[ciIdx].match(ciRe)[2].replace(/^0+/, '');
    const antes = L[ciIdx].replace(/(?<![A-Za-z0-9])[VvEe]\s*-?\s*\d{6,9}.*$/, '').trim();   // mismo renglón, antes de la cédula
    if (antes && /[A-Za-zÁÉÍÓÚÑ]{3,}/.test(antes)) out.propietario = bonito(antes);
    else if (ciIdx > 0 && /^[A-Za-zÁÉÍÓÚÑáéíóúñ\s.]{5,60}$/.test(L[ciIdx - 1]) && !CLASES.some((c) => LN[ciIdx - 1].includes(c))) out.propietario = bonito(L[ciIdx - 1]);
  }
  if (!out.propietario) {
    const prop = valorDe(L, ['PROPIETARIO', 'NOMBRE DEL PROPIETARIO', 'NOMBRES Y APELLIDOS'], (v) => /[A-Za-zÁÉÍÓÚÑ]{3,}/.test(v) && !/\d{4,}/.test(v));
    if (prop) out.propietario = bonito(prop);
  }

  // ---- Marca: etiqueta MARCA o marca conocida en cualquier renglón ----
  let marcaIdx = -1, marcaTxt = '';
  const marcaLab = valorDe(L, ['MARCA'], (v) => !/\d{5,}/.test(v));
  if (marcaLab) { marcaTxt = N(marcaLab); }
  const conocidas = [...MARCAS].sort((a, b) => b.length - a.length);
  LN.forEach((l, i) => { if (marcaIdx >= 0) return; const k = conocidas.find((m) => new RegExp('(?<![A-Z])' + m + '(?![A-Z])').test(l)); if (k) { marcaIdx = i; if (!marcaTxt) marcaTxt = k; } });
  if (marcaTxt) {
    const k = conocidas.find((m) => marcaTxt.includes(m));
    out.marca = bonito(k || marcaTxt);
    if (k && out.marca === 'Bmw') out.marca = 'BMW';
    if (k && out.marca === 'Jac') out.marca = 'JAC';
    if (k && out.marca === 'Byd') out.marca = 'BYD';
    if (k && out.marca === 'Mg') out.marca = 'MG';
  }

  // Palabras de nombres de personas (propietario detectado o el elegido en el formulario): NUNCA pueden ser el modelo
  const palabrasNombre = new Set([out.propietario, ...((opts && opts.excluir) || [])].filter(Boolean).flatMap((t) => N(t).split(' ')).filter((w) => w.length >= 3));
  const esNombrePersona = (txt, idx) => {
    const t = N(txt);
    const ws = t.split(' ').filter((w) => w.length >= 2);
    if (!ws.length) return false;
    if (idx != null && ciIdx >= 0 && idx === ciIdx - 1) return true;                       // renglón justo antes de la cédula = propietario
    const comunes = ws.filter((w) => palabrasNombre.has(w)).length;
    if (comunes >= 1 && comunes >= Math.ceil(ws.length / 2)) return true;                    // comparte palabras con el propietario
    if (/^[A-Z.\s]+$/.test(t) && ws.length >= 3 && !/\d/.test(t)) return true;             // 3+ palabras sin números = parece nombre
    return false;
  };
  // ---- Modelo: etiqueta MODELO o el renglón que sigue a la marca (ej. "GETZ / GLS 1.6L A/T") ----
  let modelo = valorDe(L, ['MODELO', 'VERSION'], (v) => !/^\d{4}$/.test(v.trim()) && !esNombrePersona(v));
  if (!modelo && marcaIdx >= 0) {
    const mismo = L[marcaIdx].replace(new RegExp('(^|.*?)' + (marcaTxt ? marcaTxt.split(' ')[0] : 'XXXX') + '\\s*', 'i'), '').trim();
    const cands = [[mismo, marcaIdx], [L[marcaIdx + 1], marcaIdx + 1], [L[marcaIdx + 2], marcaIdx + 2]];
    const sig = cands.find(([x, i]) => x && x.length >= 2 && !CLASES.some((c) => N(x).includes(c)) && !/^\d+$/.test(x) && !ciRe.test(N(x)) && !esNombrePersona(x, i) && !COLORES.some((c) => N(x) === c));
    if (sig) modelo = sig[0];
  }
  if (modelo) {
    const parte = String(modelo).split('/')[0].trim();
    out.modelo = bonito(parte || modelo);
    if (String(modelo).includes('/')) out.version = limpiar(String(modelo).split('/').slice(1).join('/'));
  }

  // ---- Año: etiqueta o renglón que sea solo el año (evita el N.º del certificado) ----
  const anioLab = valorDe(L, ['ANO DE FABRICACION', 'ANO MODELO', 'ANO FABRICACION', 'ANO', 'FABRICACION'], (v) => /(19|20)\d{2}/.test(v));
  let am = anioLab && anioLab.match(/(?<!\d)(19[5-9]\d|20[0-3]\d)(?!\d)/);
  if (!am) { const sol = LN.find((l) => /^(19[5-9]\d|20[0-3]\d)$/.test(l.replace(/[^0-9]/g, '')) && l.replace(/[^0-9]/g, '').length === 4 && l.length <= 7); if (sol) am = [sol.replace(/[^0-9]/g, '')]; }
  if (!am) { const m = texto.match(/(?<![0-9A-Z])(19[5-9]\d|20[0-3]\d)(?![0-9A-Z])/); if (m) am = m; }
  if (am) out.anio = am[0] || am[1];

  // ---- Color: etiqueta COLOR o color conocido en cualquier renglón ----
  const colorLab = valorDe(L, ['COLOR'], (v) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ\s/\-]{3,25}$/.test(v));
  if (colorLab) out.color = bonito(colorLab);
  else {
    for (const l of LN) { const k = COLORES.find((c) => new RegExp('(?<![A-Z])' + c + '(?![A-Z])').test(l)); if (k) { out.color = bonito(k); break; } }
  }
  return out;
}

export function parsePersona(lineas) {
  const out = {};
  const texto = lineas.join('\n');
  // Documento: cédula venezolana V-12.345.678 / E-84.123.456 ; DNI de 8 dígitos
  const ced = N(texto).match(/\b([VE])\s*[-.:]?\s*(\d{1,2}[.\s]?\d{3}[.\s]?\d{3})\b/);
  if (ced) { out.documento = ced[2].replace(/\D/g, ''); out.tipoDoc = ced[1] === 'E' ? 'Cédula E' : 'Cédula V'; }
  else {
    const lab = valorDe(lineas, ['DNI', 'DOCUMENTO', 'CEDULA', 'C.I', 'N DE DOCUMENTO', 'NUMERO'], (v) => /\d{6,}/.test(v));
    const dm = (lab || texto).replace(/[.\s]/g, ' ').match(/\b\d{8,10}\b|\b\d{2}\s?\d{3}\s?\d{3}\b/);
    if (dm) out.documento = dm[0].replace(/\D/g, '');
  }
  const soloLetras = (v) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ\s'.]{2,60}$/.test(v.trim());
  const ap = valorDe(lineas, ['APELLIDOS', 'APELLIDO', 'PRIMER APELLIDO'], soloLetras);
  const nom = valorDe(lineas, ['PRENOMBRES', 'PRE NOMBRES', 'NOMBRES', 'NOMBRE'], soloLetras);
  if (ap) out.apellidos = bonito(ap);
  if (nom) out.nombres = bonito(nom);
  if (out.nombres || out.apellidos) out.nombre = limpiar((out.nombres || '') + ' ' + (out.apellidos || ''));
  return out;
}

const PISTAS_VEH = ['PLACA', 'SERIAL', 'N.I.V', 'CERTIFICADO', 'CIRCULACION', 'MARCA', 'MODELO', 'INTT', 'PROPIETARIO', 'REGISTRO', 'VEHICULO'];
const PISTAS_PER = ['CEDULA', 'IDENTIDAD', 'APELLIDOS', 'NOMBRES', 'DNI', 'DOCUMENTO', 'NACIONAL', 'REPUBLICA', 'NACIMIENTO'];
function puntaje(lineas, tipo) {
  const t = N(lineas.join('\n'));
  const pistas = tipo === 'vehiculo' ? PISTAS_VEH : PISTAS_PER;
  let p = pistas.reduce((n, k) => n + (t.includes(k) ? 3 : 0), 0);
  if (tipo === 'vehiculo') { if (/[A-Z]{2}\d{3}[A-Z]{2}/.test(t)) p += 3; if (/[A-HJ-NPR-Z0-9]{17}/.test(t.replace(/[^A-Z0-9\n]/g, ''))) p += 3; }
  else if (/\b\d{7,9}\b/.test(t)) p += 2;
  return p + Math.min(lineas.length, 20) * 0.1;
}
export async function leerTextoDeImagen(uri, tipo) {
  if (!TE || TE.isSupported === false) throw new Error('Este teléfono no permite leer texto de fotos.');
  const aLineas = (r) => (Array.isArray(r) ? r : String(r || '').split('\n')).map((x) => String(x || '').trim()).filter(Boolean);
  // El carnet suele fotografiarse de lado: se prueba la foto tal cual y girada, y se queda con la que mejor se lee.
  let mejor = { lineas: [], p: -1 };
  const giros = [0, 90, 270, 180];
  for (const g of giros) {
    try {
      let u = uri;
      if (g && IM) { const r = await IM.manipulateAsync(uri, [{ rotate: g }], { compress: 0.95, format: IM.SaveFormat.JPEG }); u = r.uri; }
      else if (g && !IM) continue;
      const lineas = aLineas(await TE.extractTextFromImage(u));
      const p = puntaje(lineas, tipo);
      if (p > mejor.p) mejor = { lineas, p };
      if (p >= 9) break;
    } catch (e) { /* sigue con el siguiente giro */ }
  }
  return mejor.lineas;
}

// Botón "Registrar con foto". tipo: 'vehiculo' | 'persona'. onDatos(objeto) recibe lo que se pudo leer.
export function BotonEscanear({ tipo, onDatos, texto, requiere, excluir }) {
  const [leyendo, setLeyendo] = useState(false);
  const procesar = async (uri) => {
    setLeyendo(true);
    try {
      const lineas = await leerTextoDeImagen(uri, tipo);
      const datos = tipo === 'vehiculo' ? parseVehiculo(lineas, { excluir }) : parsePersona(lineas);
      const n = Object.keys(datos).length;
      if (!n) { Alert.alert('No se pudo leer', 'No encontré datos en la foto. Intenta de nuevo con buena luz, el documento plano y sin reflejos, o escríbelos a mano.'); return; }
      onDatos(datos);
      Alert.alert('Datos leídos ✓', 'Se llenaron ' + n + ' campo(s). Revisa que estén correctos antes de guardar.');
    } catch (e) {
      Alert.alert('No se pudo leer la foto', (e && e.message) || 'Intenta de nuevo o escribe los datos a mano.');
    } finally { setLeyendo(false); }
  };
  const abrir = async (camara) => {
    try {
      if (camara) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) { Alert.alert('Permiso', 'Se necesita acceso a la cámara.'); return; }
        await new Promise((ok) => setTimeout(ok, 250));
        const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
        if (r && !r.canceled && r.assets && r.assets[0]) await procesar(r.assets[0].uri);
      } else {
        const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!p.granted) { Alert.alert('Permiso', 'Se necesita acceso a las fotos.'); return; }
        await new Promise((ok) => setTimeout(ok, 250));
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
        if (r && !r.canceled && r.assets && r.assets[0]) await procesar(r.assets[0].uri);
      }
    } catch (e) { Alert.alert('Error', (e && e.message) || 'No se pudo abrir la cámara.'); }
  };
  const preguntar = () => {
    if (requiere) { Alert.alert('Falta un dato', requiere); return; }
    Alert.alert(
    tipo === 'vehiculo' ? 'Registrar con foto del carnet' : 'Registrar con foto del documento',
    tipo === 'vehiculo' ? 'Toma una foto del carnet o certificado del vehículo. Se leerán los datos automáticamente.' : 'Toma una foto de la cédula o DNI. Se leerán nombres, apellidos y número.',
    [{ text: '📷 Abrir cámara', onPress: () => abrir(true) }, { text: '🖼 Elegir de galería', onPress: () => abrir(false) }, { text: 'Cancelar', style: 'cancel' }],
    );
  };
  return (
    <TouchableOpacity style={st.btn} onPress={preguntar} disabled={leyendo} activeOpacity={0.8}>
      {leyendo ? <ActivityIndicator color="#1D4ED8" /> : <Text style={st.ic}>📷</Text>}
      <View style={{ flex: 1 }}>
        <Text style={st.t}>{leyendo ? 'Leyendo el documento…' : (texto || (tipo === 'vehiculo' ? 'Registrar con foto del carnet' : 'Registrar con foto del documento'))}</Text>
        <Text style={st.s}>O llena los datos a mano más abajo</Text>
      </View>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#EAF1FF', borderWidth: 1.5, borderColor: '#93B8F5', borderRadius: 14, padding: 13, marginBottom: 12 },
  ic: { fontSize: 24 },
  t: { fontWeight: '800', fontSize: 14, color: '#1D4ED8' },
  s: { fontSize: 11.5, color: '#4b6aa8', marginTop: 2 },
});
