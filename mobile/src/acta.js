import { Alert, Linking, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { getApiUrl, getToken } from './api';

// Sube una foto o video directo a R2 (Cloudflare) usando una URL firmada que pide al
// backend — el archivo nunca pasa por el servidor, solo el link final.
// Usamos FileSystem.uploadAsync (no fetch+blob) porque fetch+blob es poco confiable en
// React Native para archivos grandes como video — es la causa típica de "Network request
// failed" al subir videos.
export async function subirMedia(localUri, tipo, contentType, onProgreso) {
  const base = getApiUrl();
  if (!base) throw new Error('Servidor no configurado');
  const token = await getToken();
  const ext = tipo === 'video' ? 'mp4' : 'jpg';
  const r = await fetch(base + '/api/media/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ tipo, ext, contentType }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'No se pudo preparar la subida');
  const { uploadUrl, publicUrl } = data;
  if (onProgreso) onProgreso(0.2);
  try {
    const resultado = await FileSystem.uploadAsync(uploadUrl, localUri, {
      httpMethod: 'PUT',
      headers: { 'Content-Type': contentType },
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    });
    if (resultado.status < 200 || resultado.status >= 300) {
      throw new Error('El servidor de almacenamiento respondió con error ' + resultado.status);
    }
  } catch (e) {
    throw new Error('No se pudo subir el archivo — revisa tu conexión a internet e intenta de nuevo. (' + (e.message || '') + ')');
  }
  if (onProgreso) onProgreso(1);
  return publicUrl;
}

// Carga perezosa: si el módulo nativo no está en el APK, no rompe la app.
function cargarModulo(nombre) {
  try {
    if (nombre === 'print') return require('expo-print');
    if (nombre === 'sharing') return require('expo-sharing');
    if (nombre === 'fs') return require('expo-file-system/legacy');
  } catch (e) { return null; }
  return null;
}


// Baja el PDF ya armado por el servidor (?formato=pdf) y abre el menú de compartir. Devuelve true si lo logró.
// No usa expo-print (que puede fallar en algunas versiones de la app); si algo falla devuelve false y se usa el método anterior.
async function compartirPDFDelServidor(urlPdf, nombre, dialogTitle) {
  try {
    const FS0 = cargarModulo('fs'); const Sh = cargarModulo('sharing');
    if (!FS0 || !FS0.downloadAsync || !FS0.cacheDirectory || !Sh || !Sh.isAvailableAsync || !(await Sh.isAvailableAsync())) return false;
    const token = await getToken();
    const destino = FS0.cacheDirectory + nombre;
    try { if (FS0.deleteAsync) await FS0.deleteAsync(destino, { idempotent: true }); } catch (e) {}
    const r = await FS0.downloadAsync(urlPdf, destino, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
    if (!r || r.status !== 200 || !r.uri) return false;
    await Sh.shareAsync(r.uri, { mimeType: 'application/pdf', dialogTitle, UTI: 'com.adobe.pdf' });
    return true;
  } catch (e) { return false; }
}

// Arma un nombre de archivo significativo: Orden-<n>_<placa>_<fecha>
function nombreArchivo(veh, tipo) {
  const pre = tipo === 'trabajo' ? 'Trabajo' : 'Acta';
  const orden = veh.numOrden ? 'OS' + String(veh.numOrden).padStart(4, '0') : '';
  const placa = (veh.plate || '').replace(/[^A-Za-z0-9]/g, '');
  const fecha = new Date().toISOString().slice(0, 10);
  return [pre, orden, placa, fecha].filter(Boolean).join('_') + '.pdf';
}

export function urlDocumento(tallerId, vehId, tipo = 'acta', histId) {
  const base = getApiUrl();
  if (!base) return '';
  return `${base}/api/${tipo === 'trabajo' ? 'trabajo' : 'acta'}/${tallerId}/${vehId}` + (histId ? '?hist=' + histId : '');
}

// Abre el documento en el navegador del teléfono (siempre funciona).
export async function abrirEnNavegador(tallerId, veh, tipo = 'acta') {
  const url = urlDocumento(tallerId, veh.id, tipo, veh.histId);
  if (!url) { Alert.alert('Servidor no configurado', 'Cierra sesión y escribe la dirección del servidor en la pantalla de inicio.'); return; }
  try { await Linking.openURL(url); }
  catch (e) { Alert.alert('No se pudo abrir', url); }
}

// Genera y comparte en PDF una cotización (mismo flujo que el Acta, pero apuntando a /api/cotizacion)
export async function compartirCotizacionPDF(tallerId, cot) {
  const base = getApiUrl();
  if (!base) { Alert.alert('Servidor no configurado', 'Cierra sesión y escribe la dirección del servidor en la pantalla de inicio.'); return; }
  const titulo = 'Cotización';
  const numTxt = cot.num ? 'P-' + String(cot.num).padStart(6, '0') : String(cot.id);

  const Print = cargarModulo('print');
  const Sharing = cargarModulo('sharing');
  const urlDoc = `${base}/api/cotizacion/${tallerId}/${cot.id}`;
  if (await compartirPDFDelServidor(urlDoc + '?formato=pdf', 'Cotizacion_' + String(numTxt).replace(/[^A-Za-z0-9-]/g, '') + '.pdf', titulo + ' ' + numTxt)) return;

  if (!Print || !Print.printToFileAsync) {
    Alert.alert(titulo, 'Se abrirá en el navegador. Desde ahí puedes imprimirlo, guardarlo como PDF o compartirlo.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Abrir', onPress: () => Linking.openURL(urlDoc).catch(() => Alert.alert('No se pudo abrir', urlDoc)) },
    ]);
    return;
  }

  try {
    let html;
    try {
      const token = await getToken();
      const res = await fetch(`${urlDoc}?raw=1`, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
      if (!res.ok) throw new Error('servidor ' + res.status);
      html = await res.text();
    } catch (netErr) {
      Alert.alert('Sin conexión', 'No se pudo obtener el documento del servidor.\n\n' + (netErr.message || ''), [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
      ]);
      return;
    }
    if (!html || html.length < 100) { Alert.alert(titulo, 'El documento aún no tiene contenido.'); return; }

    let uri;
    try {
      const out = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 }); // A4 en puntos
      uri = out && out.uri;
    } catch (pdfErr) {
      Alert.alert('No se pudo crear el PDF', (pdfErr.message || '') + '\n\nPuedes abrirlo en el navegador.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
      ]);
      return;
    }
    if (!uri) { Alert.alert('No se pudo crear el PDF', 'El archivo salió vacío.'); return; }

    try {
      const FS = cargarModulo('fs');
      if (FS && FS.moveAsync && FS.cacheDirectory) {
        const destino = FS.cacheDirectory + 'Cotizacion_' + numTxt.replace(/[^A-Za-z0-9-]/g, '') + '_' + new Date().toISOString().slice(0, 10) + '.pdf';
        try { if (FS.deleteAsync) await FS.deleteAsync(destino, { idempotent: true }); } catch (e) {}
        await FS.moveAsync({ from: uri, to: destino });
        uri = destino;
      }
    } catch (e) {}

    let puedeCompartir = false;
    try { puedeCompartir = Sharing && Sharing.isAvailableAsync ? await Sharing.isAvailableAsync() : false; } catch (e) { puedeCompartir = false; }

    if (puedeCompartir) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: titulo + ' ' + numTxt, UTI: 'com.adobe.pdf' });
    } else if (Print.printAsync) {
      await Print.printAsync({ uri });
    } else {
      Alert.alert(titulo, 'PDF generado en:\n' + uri);
    }
  } catch (e) {
    Alert.alert('Error', (e && e.message) || 'No se pudo generar el documento.', [
      { text: 'Cerrar', style: 'cancel' },
      { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
    ]);
  }
}

// Comparte el resumen en PDF de los vehículos en espera (Órdenes de Taller)
export async function compartirResumenEsperaPDF(tallerId, estado = 'espera') {
  const base = getApiUrl();
  if (!base) { Alert.alert('Servidor no configurado', 'Cierra sesión y escribe la dirección del servidor en la pantalla de inicio.'); return; }
  const TITULOS = { espera: 'En espera', rep: 'En reparación', term: 'Terminado', todos: 'Todos los estados' };
  const titulo = 'Resumen — ' + (TITULOS[estado] || 'En espera');
  const Print = cargarModulo('print');
  const Sharing = cargarModulo('sharing');
  const urlDoc = `${base}/api/resumen-espera/${tallerId}?estado=${estado}`;
  if (await compartirPDFDelServidor(urlDoc + '&formato=pdf', 'Resumen_' + estado + '.pdf', titulo)) return;

  if (!Print || !Print.printToFileAsync) {
    Alert.alert(titulo, 'Se abrirá en el navegador. Desde ahí puedes imprimirlo, guardarlo como PDF o compartirlo.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Abrir', onPress: () => Linking.openURL(urlDoc).catch(() => Alert.alert('No se pudo abrir', urlDoc)) },
    ]);
    return;
  }
  try {
    let html;
    try {
      const token = await getToken();
      const res = await fetch(`${urlDoc}&raw=1`, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
      if (!res.ok) throw new Error('servidor ' + res.status);
      html = await res.text();
    } catch (netErr) {
      Alert.alert('Sin conexión', 'No se pudo obtener el documento del servidor.\n\n' + (netErr.message || ''), [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
      ]);
      return;
    }
    if (!html || html.length < 100) { Alert.alert(titulo, 'El documento aún no tiene contenido.'); return; }
    let uri;
    try {
      const out = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 }); // A4 en puntos
      uri = out && out.uri;
    } catch (pdfErr) {
      Alert.alert('No se pudo crear el PDF', (pdfErr.message || '') + '\n\nPuedes abrirlo en el navegador.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
      ]);
      return;
    }
    if (!uri) { Alert.alert('No se pudo crear el PDF', 'El archivo salió vacío.'); return; }
    try {
      const FS = cargarModulo('fs');
      if (FS && FS.moveAsync && FS.cacheDirectory) {
        const destino = FS.cacheDirectory + 'Resumen_espera_' + new Date().toISOString().slice(0, 10) + '.pdf';
        try { if (FS.deleteAsync) await FS.deleteAsync(destino, { idempotent: true }); } catch (e) {}
        await FS.moveAsync({ from: uri, to: destino });
        uri = destino;
      }
    } catch (e) {}
    let puedeCompartir = false;
    try { puedeCompartir = Sharing && Sharing.isAvailableAsync ? await Sharing.isAvailableAsync() : false; } catch (e) { puedeCompartir = false; }
    if (puedeCompartir) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: titulo, UTI: 'com.adobe.pdf' });
    } else if (Print.printAsync) {
      await Print.printAsync({ uri });
    } else {
      Alert.alert(titulo, 'PDF generado en:\n' + uri);
    }
  } catch (e) {
    Alert.alert('Error', (e && e.message) || 'No se pudo generar el documento.', [
      { text: 'Cerrar', style: 'cancel' },
      { text: 'Abrir en navegador', onPress: () => Linking.openURL(urlDoc).catch(() => {}) },
    ]);
  }
}

// Genera el PDF y abre el menú de compartir. Si no se puede, ofrece el navegador.
export async function compartirActaPDF(tallerId, veh, tipo = 'acta') {
  const base = getApiUrl();
  if (!base) {
    Alert.alert('Servidor no configurado', 'Cierra sesión y escribe la dirección del servidor en la pantalla de inicio.');
    return;
  }
  const ruta = tipo === 'trabajo' ? 'trabajo' : 'acta';
  const titulo = tipo === 'trabajo' ? 'Informe de trabajo' : 'Acta';

  const Print = cargarModulo('print');
  const Sharing = cargarModulo('sharing');

  // 1º intento: bajar el PDF ya armado por el servidor y compartirlo (no depende de expo-print, que en algunas
  // versiones de la app falla con "PrintOptions"). Si algo falla, sigue el método de siempre más abajo.
  try {
    const FS0 = cargarModulo('fs');
    if (FS0 && FS0.downloadAsync && FS0.cacheDirectory && Sharing && Sharing.isAvailableAsync && (await Sharing.isAvailableAsync())) {
      const token = await getToken();
      const destino0 = FS0.cacheDirectory + nombreArchivo(veh, tipo);
      try { if (FS0.deleteAsync) await FS0.deleteAsync(destino0, { idempotent: true }); } catch (e) {}
      const r0 = await FS0.downloadAsync(`${base}/api/${ruta}/${tallerId}/${veh.id}?formato=pdf` + (veh.histId ? '&hist=' + veh.histId : ''), destino0,
        { headers: token ? { Authorization: 'Bearer ' + token } : {} });
      if (r0 && r0.status === 200 && r0.uri) {
        await Sharing.shareAsync(r0.uri, { mimeType: 'application/pdf', dialogTitle: titulo + ' — ' + (veh.model || 'vehículo'), UTI: 'com.adobe.pdf' });
        return;
      }
    }
  } catch (e) { /* si falla, se usa el método anterior */ }

  // Sin módulos nativos → abrir en el navegador (desde ahí se puede imprimir/compartir)
  if (!Print || !Print.printToFileAsync) {
    Alert.alert(titulo, 'Se abrirá en el navegador. Desde ahí puedes imprimirlo, guardarlo como PDF o compartirlo.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Abrir', onPress: () => abrirEnNavegador(tallerId, veh, tipo) },
    ]);
    return;
  }

  try {
    // 1) Traer el HTML
    let html;
    try {
      const token = await getToken();
      const res = await fetch(`${base}/api/${ruta}/${tallerId}/${veh.id}?raw=1` + (veh.histId ? '&hist=' + veh.histId : ''), {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      if (!res.ok) throw new Error('servidor ' + res.status);
      html = await res.text();
    } catch (netErr) {
      Alert.alert('Sin conexión', 'No se pudo obtener el documento del servidor.\n\n' + (netErr.message || ''), [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => abrirEnNavegador(tallerId, veh, tipo) },
      ]);
      return;
    }
    if (!html || html.length < 100) { Alert.alert(titulo, 'El documento aún no tiene contenido.'); return; }

    // 2) Convertir a PDF (el propio teléfono lo arma — es el motor que siempre funcionó bien)
    let uri;
    try {
      const out = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 }); // A4 en puntos
      uri = out && out.uri;
    } catch (pdfErr) {
      Alert.alert('No se pudo crear el PDF', (pdfErr.message || '') + '\n\nPuedes abrirlo en el navegador.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir en navegador', onPress: () => abrirEnNavegador(tallerId, veh, tipo) },
      ]);
      return;
    }
    if (!uri) { Alert.alert('No se pudo crear el PDF', 'El archivo salió vacío.'); return; }

    // Renombrar el PDF a un nombre significativo (N° orden, placa, fecha) si se puede
    try {
      const FS = cargarModulo('fs');
      if (FS && FS.moveAsync && FS.cacheDirectory) {
        const destino = FS.cacheDirectory + nombreArchivo(veh, tipo);
        try { if (FS.deleteAsync) await FS.deleteAsync(destino, { idempotent: true }); } catch (e) {}
        await FS.moveAsync({ from: uri, to: destino });
        uri = destino;
      }
    } catch (e) { /* si falla el renombrado, se comparte igual con el nombre original */ }

    // 3) Compartir
    let puedeCompartir = false;
    try { puedeCompartir = Sharing && Sharing.isAvailableAsync ? await Sharing.isAvailableAsync() : false; } catch (e) { puedeCompartir = false; }

    if (puedeCompartir) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: titulo + ' — ' + (veh.model || 'vehículo'),
        UTI: 'com.adobe.pdf',
      });
    } else {
      Alert.alert(titulo, 'PDF generado en:\n' + uri);
    }
  } catch (e) {
    Alert.alert('Error', (e && e.message) || 'No se pudo generar el documento.', [
      { text: 'Cerrar', style: 'cancel' },
      { text: 'Abrir en navegador', onPress: () => abrirEnNavegador(tallerId, veh, tipo) },
    ]);
  }
}
