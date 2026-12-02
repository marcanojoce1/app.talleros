import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert, ActivityIndicator, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

// Lectura de documentos con la cámara (OCR en el teléfono, sin internet y sin costo):
//  - 'vehiculo': carnet / certificado de registro del vehículo → placa, serial, marca, modelo, año, color, propietario
//  - 'persona' : cédula / DNI → nombres, apellidos y número de documento
let TE = null;
try { TE = require('expo-text-extractor'); } catch (e) { TE = null; }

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

export function parseVehiculo(lineas) {
  const texto = N(lineas.join('\n')).replace(/[Oo](?=\d{3})/g, '0');
  const out = {};
  // Placa (Venezuela nueva AB123CD, antigua ABC12D / 12ABC3, Perú ABC-123)
  const pRe = /\b([A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{2}[A-Z]?|\d{2}[A-Z]{2}\d{2}[A-Z]?|[A-Z0-9]{3}-\d{3})\b/;
  const pLab = valorDe(lineas, ['PLACA', 'PLACAS'], (v) => pRe.test(N(v).replace(/\s/g, '')));
  const pm = pLab ? N(pLab).replace(/\s/g, '').match(pRe) : texto.match(pRe);
  if (pm) out.plate = pm[1];
  // VIN / serial de carrocería (17 caracteres)
  const vin = valorDe(lineas, ['SERIAL N.I.V', 'SERIAL NIV', 'N.I.V', 'NIV', 'VIN', 'SERIAL DE CARROCERIA', 'SERIAL CARROCERIA', 'N SERIE', 'NRO SERIE', 'SERIAL'], (v) => /[A-Z0-9]{11,17}/.test(N(v).replace(/\s/g, '')));
  const vm = (vin ? N(vin).replace(/\s/g, '') : '').match(/[A-HJ-NPR-Z0-9]{17}/) || texto.replace(/[\s-]/g, '').match(/[A-HJ-NPR-Z0-9]{17}/);
  if (vm) out.vin = vm[0]; else if (vin) out.vin = N(vin).replace(/\s/g, '');
  const marca = valorDe(lineas, ['MARCA'], (v) => !/\d{5,}/.test(v));
  if (marca) out.marca = bonito(marca);
  const modelo = valorDe(lineas, ['MODELO', 'VERSION'], (v) => !/^\d{4}$/.test(v.trim()));
  if (modelo) out.modelo = bonito(modelo);
  const anio = valorDe(lineas, ['ANO DE FABRICACION', 'ANO MODELO', 'ANO FABRICACION', 'ANO', 'FABRICACION'], (v) => /(19|20)\d{2}/.test(v));
  const am = anio && anio.match(/(19|20)\d{2}/);
  if (am) out.anio = am[0];
  const color = valorDe(lineas, ['COLOR'], (v) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ\s/\-]{3,25}$/.test(v));
  if (color) out.color = bonito(color);
  const prop = valorDe(lineas, ['PROPIETARIO', 'NOMBRE DEL PROPIETARIO', 'NOMBRES Y APELLIDOS', 'NOMBRE'], (v) => /[A-Za-zÁÉÍÓÚÑ]{3,}/.test(v) && !/\d{4,}/.test(v));
  if (prop) out.propietario = bonito(prop);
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

export async function leerTextoDeImagen(uri) {
  if (!TE || TE.isSupported === false) throw new Error('Este teléfono no permite leer texto de fotos.');
  const r = await TE.extractTextFromImage(uri);
  return (Array.isArray(r) ? r : String(r || '').split('\n')).map((x) => String(x || '').trim()).filter(Boolean);
}

// Botón "Registrar con foto". tipo: 'vehiculo' | 'persona'. onDatos(objeto) recibe lo que se pudo leer.
export function BotonEscanear({ tipo, onDatos, texto }) {
  const [leyendo, setLeyendo] = useState(false);
  const procesar = async (uri) => {
    setLeyendo(true);
    try {
      const lineas = await leerTextoDeImagen(uri);
      const datos = tipo === 'vehiculo' ? parseVehiculo(lineas) : parsePersona(lineas);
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
  const preguntar = () => Alert.alert(
    tipo === 'vehiculo' ? 'Registrar con foto del carnet' : 'Registrar con foto del documento',
    tipo === 'vehiculo' ? 'Toma una foto del carnet o certificado del vehículo. Se leerán los datos automáticamente.' : 'Toma una foto de la cédula o DNI. Se leerán nombres, apellidos y número.',
    [{ text: '📷 Abrir cámara', onPress: () => abrir(true) }, { text: '🖼 Elegir de galería', onPress: () => abrir(false) }, { text: 'Cancelar', style: 'cancel' }],
  );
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
