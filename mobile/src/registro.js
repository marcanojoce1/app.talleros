// Registro por INVITACIÓN (enlace o QR que comparte el administrador).
// - El enlace/QR abre Google Play con un "referrer" (inv=CÓDIGO); al abrir la app por primera vez se lee ese código.
// - Si la app ya estaba instalada, el enlace abre la app con talleros://unirse/CÓDIGO.
// - Si nada de eso funciona, la persona escribe el código a mano ("Tengo un código de invitación").
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, StyleSheet, Modal, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { ModalKB, Dropdown } from './ui';
import { BotonEscanear } from './ocr';

// Especialidades más conocidas (la última, "Otros", deja escribir la propia; el administrador la puede editar después)
export const ESPECIALIDADES = [
  'Mecánica general', 'Motor', 'Frenos', 'Suspensión y dirección', 'Electricidad automotriz (electricista)',
  'Cajas automáticas', 'Transmisión mecánica (cajas sincrónicas)', 'Inyección y diagnóstico electrónico (scanner)',
  'Aire acondicionado', 'Latonería y pintura', 'Alineación y balanceo', 'Cauchos y rines', 'Cambio de aceite y lubricación',
  'Radiadores y enfriamiento', 'Escape y silenciadores', 'Embrague', 'Diésel y camiones', 'Soldadura y tornería', 'Otros',
];
const TIPO_DOC = ['Cédula V', 'Cédula E', 'RIF', 'Pasaporte'];

// ---------- detectar el código ----------
export function extraerToken(txt) {
  const t = String(txt || '').trim();
  const m = t.match(/unirse\/([A-Za-z0-9]{6,12})/) || t.match(/inv=([A-Za-z0-9]{6,12})/);
  const cod = (m ? m[1] : t).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{6,12}$/.test(cod) ? cod : null;
}
export async function guardarInvitacionPendiente(token) { try { await AsyncStorage.setItem('inv_pendiente', token); } catch (e) { /* nada */ } }
export async function leerInvitacionPendiente() { try { return await AsyncStorage.getItem('inv_pendiente'); } catch (e) { return null; } }
export async function limpiarInvitacionPendiente() { try { await AsyncStorage.removeItem('inv_pendiente'); } catch (e) { /* nada */ } }
const oyentes = new Set();
export function suscribirInvitacion(cb) { oyentes.add(cb); return () => oyentes.delete(cb); }
export function notificarInvitacion(token) { oyentes.forEach((cb) => { try { cb(token); } catch (e) { /* nada */ } }); }

// Primer arranque tras instalar desde Google Play con el enlace: lee el "referrer"
export async function leerReferrerInstalacion() {
  try {
    if (await AsyncStorage.getItem('inv_ref_chk')) return null;
    await AsyncStorage.setItem('inv_ref_chk', '1');
    let App = null; try { App = require('expo-application'); } catch (e) { App = null; }
    if (!App || !App.getInstallReferrerAsync) return null;
    const ref = await App.getInstallReferrerAsync();
    return extraerToken(String(ref || '').includes('inv=') ? ref : '') || null;
  } catch (e) { return null; }
}

// ---------- pantalla de registro ----------
export function RegistroInvitacion({ visible, token, info, onClose, onListo }) {
  const esTecnico = info && info.rol === 'mecanico';
  const [f, setF] = useState({ nombre: '', tipoDoc: 'Cédula V', doc: '', paisCod: '+58', telNum: '', correo: '', dir: '', sp: '', spOtro: '', usuario: '', password: '', password2: '' });
  const [ver, setVer] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));

  const enviar = async () => {
    setErr('');
    const sp = f.sp === 'Otros' ? f.spOtro.trim() : f.sp;
    if (f.nombre.trim().length < 3) return setErr('Escribe tu nombre y apellido completos.');
    if (f.doc.replace(/[^A-Za-z0-9]/g, '').length < 4) return setErr('Escribe tu número de documento (cédula).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.correo.trim())) return setErr('Escribe un correo válido.');
    if (esTecnico && !sp) return setErr(f.sp === 'Otros' ? 'Escribe tu especialidad.' : 'Elige tu especialidad (o "Otros" y escríbela).');
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(f.usuario.trim())) return setErr('El usuario debe tener de 3 a 30 letras o números, sin espacios.');
    if (f.password.length < 6) return setErr('La contraseña debe tener al menos 6 caracteres.');
    if (f.password !== f.password2) return setErr('Las contraseñas no coinciden.');
    setEnviando(true);
    try {
      const tel = f.telNum.trim() ? (f.paisCod.trim() || '+58') + ' ' + f.telNum.trim() : '';
      const r = await api('/api/invitaciones/' + token + '/registro', {
        method: 'POST', _reintento: false,
        body: JSON.stringify({ nombre: f.nombre.trim(), tipoDoc: f.tipoDoc, doc: f.doc.trim(), tel, telNum: f.telNum.trim(), paisCod: f.paisCod.trim() || '+58', correo: f.correo.trim(), dir: f.dir.trim(), sp, usuario: f.usuario.trim(), password: f.password }),
      });
      await limpiarInvitacionPendiente();
      onListo && onListo({ ...r, usuario: f.usuario.trim(), password: f.password });
    } catch (e) { setErr(e.message || 'No se pudo completar el registro.'); } finally { setEnviando(false); }
  };

  return (
    <ModalKB visible={!!visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#f3f4f6' }}>
        <View style={st.head}>
          <TouchableOpacity onPress={onClose}><Text style={{ color: '#9aa3ad', fontSize: 15, fontWeight: '700' }}>✕ Cerrar</Text></TouchableOpacity>
          <Text style={st.hT}>Registro de {esTecnico ? 'técnico' : 'cliente'}</Text>
          <Text style={st.hS}>{info ? info.taller : ''}</Text>
        </View>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          {info && info.aprobacion ? <Text style={st.aviso}>Cuando termines, el administrador del taller deberá aprobar tu registro antes de que puedas entrar.</Text> : null}
          <BotonEscanear tipo="persona" texto="📷 Escanear mi cédula (opcional)" onDatos={(d) => { if (d.nombre) set('nombre', d.nombre); if (d.documento) set('doc', d.documento); if (d.tipoDoc && TIPO_DOC.includes(d.tipoDoc)) set('tipoDoc', d.tipoDoc); }} />
          <Text style={st.l}>Nombre y apellido *</Text>
          <TextInput style={st.i} value={f.nombre} onChangeText={(v) => set('nombre', v)} autoCapitalize="words" />
          <Text style={st.l}>Tipo de documento</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {TIPO_DOC.map((t) => (
              <TouchableOpacity key={t} onPress={() => set('tipoDoc', t)} style={[st.pill, f.tipoDoc === t && st.pillOn]}><Text style={[st.pillT, f.tipoDoc === t && { color: '#16191d' }]}>{t}</Text></TouchableOpacity>
            ))}
          </View>
          <Text style={st.l}>Número de documento *</Text>
          <TextInput style={st.i} value={f.doc} onChangeText={(v) => set('doc', v)} autoCapitalize="characters" />
          {esTecnico ? (
            <View style={{ marginTop: 4 }}>
              <Dropdown label="Especialidad *" value={f.sp} onChange={(v) => set('sp', v)} options={(info.especialidades && info.especialidades.length) ? info.especialidades : ESPECIALIDADES} placeholder="Elige tu especialidad" />
              {f.sp === 'Otros' ? (<><Text style={st.l}>¿Cuál es tu especialidad? *</Text><TextInput style={st.i} value={f.spOtro} onChangeText={(v) => set('spOtro', v)} placeholder="Ej: Gas vehicular, motos…" /></>) : null}
            </View>
          ) : null}
          <Text style={st.l}>Teléfono</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput style={[st.i, { width: 78 }]} value={f.paisCod} onChangeText={(v) => set('paisCod', v)} keyboardType="phone-pad" />
            <TextInput style={[st.i, { flex: 1 }]} value={f.telNum} onChangeText={(v) => set('telNum', v)} keyboardType="phone-pad" placeholder="4141234567" />
          </View>
          <Text style={st.l}>Correo electrónico *</Text>
          <TextInput style={st.i} value={f.correo} onChangeText={(v) => set('correo', v)} autoCapitalize="none" keyboardType="email-address" />
          {!esTecnico ? (<><Text style={st.l}>Dirección</Text><TextInput style={st.i} value={f.dir} onChangeText={(v) => set('dir', v)} /></>) : null}
          <Text style={[st.l, { marginTop: 18, fontSize: 14, color: '#16191d', fontWeight: '800' }]}>Tu acceso a la app</Text>
          <Text style={st.l}>Usuario *</Text>
          <TextInput style={st.i} value={f.usuario} onChangeText={(v) => set('usuario', v)} autoCapitalize="none" autoCorrect={false} placeholder="sin espacios" />
          <Text style={st.l}>Contraseña * (mínimo 6 caracteres)</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextInput style={[st.i, { flex: 1 }]} value={f.password} onChangeText={(v) => set('password', v)} secureTextEntry={!ver} autoCapitalize="none" />
            <TouchableOpacity onPress={() => setVer(!ver)} style={{ padding: 10 }}><Text style={{ fontSize: 18 }}>{ver ? '🙈' : '👁'}</Text></TouchableOpacity>
          </View>
          <Text style={st.l}>Confirmar contraseña *</Text>
          <TextInput style={st.i} value={f.password2} onChangeText={(v) => set('password2', v)} secureTextEntry={!ver} autoCapitalize="none" />
          {err ? <Text style={st.err}>{err}</Text> : null}
          <TouchableOpacity style={[st.btn, enviando && { opacity: 0.6 }]} onPress={enviar} disabled={enviando} activeOpacity={0.85}>
            {enviando ? <ActivityIndicator color="#16191d" /> : <Text style={st.btnT}>{esTecnico ? 'Enviar mi registro' : 'Crear mi cuenta'}</Text>}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </ModalKB>
  );
}

// Ventana para escribir el código a mano
export function CodigoInvitacion({ visible, onClose, onCodigo }) {
  const [txt, setTxt] = useState('');
  return (
    <ModalKB visible={!!visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.6)', justifyContent: 'center', padding: 24 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 18, padding: 20 }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#16191d' }}>Código de invitación</Text>
          <Text style={{ fontSize: 13, color: '#6b7480', marginTop: 6 }}>Escribe el código que te envió el taller (8 letras y números) o pega el enlace completo.</Text>
          <TextInput style={[st.i, { marginTop: 12, textAlign: 'center', fontSize: 20, letterSpacing: 3, fontWeight: '800' }]} value={txt} onChangeText={setTxt} autoCapitalize="characters" autoCorrect={false} placeholder="ABCD2345" autoFocus />
          <TouchableOpacity style={st.btn} onPress={() => { const c = extraerToken(txt); if (!c) { Alert.alert('Código no válido', 'Revisa el código o el enlace.'); return; } setTxt(''); onCodigo(c); }}><Text style={st.btnT}>Continuar</Text></TouchableOpacity>
          <TouchableOpacity onPress={onClose} style={{ alignItems: 'center', paddingTop: 14 }}><Text style={{ color: '#6b7480', fontWeight: '700' }}>Cancelar</Text></TouchableOpacity>
        </View>
      </View>
    </ModalKB>
  );
}

const st = StyleSheet.create({
  head: { backgroundColor: '#16191d', paddingTop: 44, paddingBottom: 16, paddingHorizontal: 18 },
  hT: { color: '#fff', fontSize: 20, fontWeight: '800', marginTop: 10 },
  hS: { color: '#F5B700', fontSize: 13, fontWeight: '700', marginTop: 2 },
  aviso: { backgroundColor: '#FFF6E5', borderWidth: 1, borderColor: '#F3C76B', color: '#8a5a00', borderRadius: 12, padding: 12, fontSize: 13, marginBottom: 6 },
  l: { fontSize: 12.5, fontWeight: '700', color: '#4b5563', marginTop: 12, marginBottom: 5 },
  i: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9dee5', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: '#16191d' },
  pill: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9dee5', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 14 },
  pillOn: { backgroundColor: '#F5B700', borderColor: '#F5B700' },
  pillT: { fontWeight: '700', color: '#4b5563', fontSize: 13 },
  err: { color: '#dc2626', fontWeight: '700', marginTop: 14, fontSize: 13.5 },
  btn: { backgroundColor: '#F5B700', borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 18 },
  btnT: { fontWeight: '800', fontSize: 16, color: '#16191d' },
});
