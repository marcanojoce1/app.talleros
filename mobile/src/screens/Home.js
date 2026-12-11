import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, RefreshControl, Alert, ScrollView, TextInput, Image, Modal, Linking, Share, ActivityIndicator, AppState, BackHandler } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { api, getState, getStateCache, putState, clearSession, getApiUrl, registrarNotificacionesPush } from '../api';
import { compartirActaPDF, abrirEnNavegador, urlDocumento, subirMedia } from '../acta';
import { HistorialVehiculo, normPlaca } from '../historial';
import { ProgressSlider , colorMarca, marcaDe, BotonAjustes, AjustesModal, Calendario, ModalKB, VisorFoto, fmtFH } from '../ui';
import { useTema } from '../theme';
import { ModalMiVehiculo, PreguntaVehiculo } from '../VehiculoCliente';

// El cliente solo ve los avances aprobados: los que el técnico dejó pendientes de revisión no se muestran hasta que el administrador los notifique.
// El cliente solo ve lo que el técnico o el administrador le NOTIFICÓ de forma explícita.
const avVisibleCliente = (a) => !a.pendienteRevision && a.notificadoCliente === true;
const fotosDe = (a) => (Array.isArray(a.fotos) && a.fotos.length ? a.fotos : (a.foto ? [a.foto] : []));

const STATUS = {
  espera: { l: 'En espera', c: '#64748B', bg: '#eef0f2' },
  rep: { l: 'En reparación', c: '#D97706', bg: '#fdf1e1' },
  wait: { l: 'Esperando repuestos', c: '#D97706', bg: '#fdf1e1' },
  reprog: { l: 'Reprogramado', c: '#7c3aed', bg: '#f2ecfd' },
  term: { l: 'Terminado', c: '#16A34A', bg: '#e8f6ec' },
  dev: { l: 'Devolución', c: '#dc2626', bg: '#fdecec' },
  ent: { l: 'Entregado', c: '#2563EB', bg: '#e9f0fe' },
};
const AVCOLORS = ['#2563EB', '#D97706', '#16A34A', '#7c3aed', '#be185d', '#0891b2'];
const inits = (s) => (s || '').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();

// Mini calendario para elegir el día de una cita. Devuelve 'YYYY-MM-DD'.
function CalendarioCita({ valor, onSelect, bloqueados = [] }) {
  const hoy = new Date();
  const [ver, setVer] = React.useState(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const DIAS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  const a = ver.getFullYear(), m = ver.getMonth();
  const primerDia = new Date(a, m, 1).getDay();
  const diasMes = new Date(a, m + 1, 0).getDate();
  const hoy0 = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const celdas = [];
  for (let i = 0; i < primerDia; i++) celdas.push(null);
  for (let d = 1; d <= diasMes; d++) celdas.push(d);
  const fmt = (d) => a + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  return (
    <View style={cc.wrap}>
      <View style={cc.head}>
        <TouchableOpacity onPress={() => setVer(new Date(a, m - 1, 1))} style={cc.nav}><Text style={cc.navT}>‹</Text></TouchableOpacity>
        <Text style={cc.mes}>{MESES[m]} {a}</Text>
        <TouchableOpacity onPress={() => setVer(new Date(a, m + 1, 1))} style={cc.nav}><Text style={cc.navT}>›</Text></TouchableOpacity>
      </View>
      <View style={cc.semana}>{DIAS.map((d, i) => <Text key={i} style={cc.diaSem}>{d}</Text>)}</View>
      <View style={cc.grid}>
        {celdas.map((d, i) => {
          if (!d) return <View key={i} style={cc.celda} />;
          const fechaStr = fmt(d);
          const fechaObj = new Date(a, m, d);
          const pasado = fechaObj < hoy0;
          const bloq = bloqueados.includes(fechaStr);
          const sel = valor === fechaStr;
          return (
            <TouchableOpacity key={i} style={cc.celda} disabled={pasado || bloq} onPress={() => onSelect(fechaStr)}>
              <View style={[cc.diaBox, sel && cc.diaSel, bloq && { backgroundColor: '#cbd2da' }, pasado && { opacity: 0.3 }]}>
                <Text style={[cc.diaT, sel && { color: '#fff' }, bloq && { color: '#8b95a1' }]}>{d}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
const cc = StyleSheet.create({
  wrap: { backgroundColor: '#f7f8fa', borderRadius: 12, padding: 10, marginTop: 6 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  nav: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  navT: { fontSize: 20, color: '#2563EB', fontWeight: '800' },
  mes: { fontSize: 15, fontWeight: '800', color: '#16191d' },
  semana: { flexDirection: 'row' },
  diaSem: { flex: 1, textAlign: 'center', fontSize: 11, color: '#9aa3ad', fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  celda: { width: '14.28%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', padding: 2 },
  diaBox: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  diaSel: { backgroundColor: '#2563EB' },
  diaT: { fontSize: 14, color: '#3a4048', fontWeight: '600' },
});


export default function HomeScreen({ navigation, route }) {
  useTema(); // se vuelve a dibujar al cambiar ☀️/🌙
  const me = route.params?.me || {};
  const talleresParam = route.params?.talleres || [];
  const esTécnico = me.rol === 'mecanico';
  const [taller, setTaller] = useState(talleresParam[0] || null);

  const [verVehId, setVerVehId] = useState(null); // cliente con varios vehículos: cuál tiene abierto
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(true);
  const [refrescando, setRefrescando] = useState(false); // solo cuando el usuario jala para actualizar
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState(null);   // id del trabajo desplegado
  const [tecTab, setTecTab] = useState('trabajos'); // pestaña del técnico: trabajos | pagos
  const [toast, setToastRaw] = useState(null);
  const setToast = useCallback((msg) => {
    setToastRaw(msg);
    if (msg) setTimeout(() => setToastRaw((cur) => (cur === msg ? null : cur)), 3000);
  }, []);
  const [notifOpen, setNotifOpen] = useState(false);
  const [fotoAmpliada, setFotoAmpliada] = useState(null);
  const [histPlaca, setHistPlaca] = useState(null);
  const [detOculto, setDetOculto] = useState({});
  const [vehModal, setVehModal] = useState(false);      // cliente: formulario para registrar su vehículo
  const [vehPregunta, setVehPregunta] = useState(false);  // cliente: pregunta inicial "¿deseas registrar tu vehículo?"
  const [avDetalle, setAvDetalle] = useState({}); // cliente: por vehículo, ¿ver todos los avances o solo el último?
  const [sosOpen, setSosOpen] = useState(false);
  const [sosVeh, setSosVeh] = useState(null);
  const [sosDesc, setSosDesc] = useState('');
  const [sosUbi, setSosUbi] = useState('');
  const [sosCoords, setSosCoords] = useState(null);
  const [sosGPS, setSosGPS] = useState(false);
  const [sosEnviando, setSosEnviando] = useState(false);

  // ===== CITAS =====
  const SERVICIOS_CITA = ['Cambio de aceite', 'Frenos', 'Motor', 'Suspensión', 'Sistema eléctrico', 'Aire acondicionado', 'Latonería y pintura', 'Alineación y balanceo', 'Diagnóstico'];
  const [citaOpen, setCitaOpen] = useState(false);
  const [citaPaso, setCitaPaso] = useState(1); // 1: fecha/hora, 2: servicio+obs
  const [citaFecha, setCitaFecha] = useState(null);
  const [citaHora, setCitaHora] = useState(null);
  const [citaServicio, setCitaServicio] = useState('');
  const [citaObs, setCitaObs] = useState('');
  const [citaVeh, setCitaVeh] = useState(null);
  const [citaEnviando, setCitaEnviando] = useState(false);
  const [citaVer, setCitaVer] = useState(null); // cotización (de cita) que el cliente está revisando
  const [cotizaVer, setCotizaVer] = useState(null); // cotización (directa) que el cliente está revisando

  // Control de guardados: evita que una recarga pise con datos viejos un cambio que todavía se está enviando
  // (o que falló), y reenvía solo lo que quedó pendiente (por ejemplo si se cerró la app a mitad de camino).
  const dataRef = useRef({});
  const guardado = useRef({ n: 0, ver: 0, fallo: false });
  useEffect(() => { dataRef.current = data; }, [data]);

  const cargar = useCallback(async () => {
    setError('');
    try {
      // Resolver el taller (repara cuentas viejas sin taller_id)
      let t = taller;
      if (!t) {
        const r = await api('/api/state/mi-taller');
        t = r && r.taller;
        if (t) setTaller(t);
      }
      if (!t) { setError('Tu cuenta aún no está ligada a un taller. Pide al administrador que te registre como ' + (esTécnico ? 'técnico' : 'cliente') + ' en su taller.'); setLoading(false); return; }
      // Muestra al instante lo último que se vio, mientras confirma en segundo plano si hay
      // algo nuevo — así la app no se siente "colgada" esperando al servidor.
      const cache = await getStateCache(t.id);
      const g = guardado.current;
      if (cache && g.n === 0 && !(dataRef.current && dataRef.current.vehicles)) setData(cache);
      try {
        const pend = await AsyncStorage.getItem('t_pend_' + t.id);
        if (pend) { await putState(t.id, JSON.parse(pend)); await AsyncStorage.removeItem('t_pend_' + t.id); g.fallo = false; }
        else if (g.fallo && dataRef.current && dataRef.current.vehicles) { await putState(t.id, dataRef.current); g.fallo = false; }
      } catch (e) { /* se reintentará en la próxima carga */ }
      if (g.n > 0) return; // hay un guardado en curso: no pisar lo que acaba de hacer el usuario
      const verAntes = g.ver;
      const d = await getState(t.id);
      if (g.n > 0 || g.fallo || g.ver !== verAntes) return; // el usuario guardó algo mientras se leía: esa lectura ya es vieja
      setData(d || {});
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [taller, esTécnico]);
  // Cliente recién registrado y sin vehículos: se le pregunta UNA vez si desea registrarlo (luego queda "Mis vehículos → Agregar")
  useEffect(() => {
    if (me.rol !== 'cliente' || !data || !data.vehicles || !me.id) return;
    if ((data.vehicles || []).some((v) => (v.owner || '') === me.nombre)) return;
    let vivo = true;
    AsyncStorage.getItem('t_pregveh_' + me.id).then((x) => { if (vivo && !x) setVehPregunta(true); }).catch(() => {});
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data && data.vehicles && data.vehicles.length, me && me.id]);
  const cerrarPregunta = (registrar) => {
    setVehPregunta(false);
    if (me && me.id) AsyncStorage.setItem('t_pregveh_' + me.id, '1').catch(() => {});
    if (registrar) setVehModal(true);
  };
  const cargarManual = async () => { setRefrescando(true); try { await cargar(); } finally { setRefrescando(false); } };
  useEffect(() => { cargar(); }, [cargar]);
  // Refresco automático cada 20 s: así se ven los cambios de otros (admin, técnico) sin tener que reabrir la app.
  useEffect(() => { const id = setInterval(() => { if (AppState.currentState === 'active') cargar(); }, 20000); return () => clearInterval(id); }, [cargar]);
  useEffect(() => { registrarNotificacionesPush(); }, []);

  // Al volver de segundo plano después de un rato, el servidor gratuito puede haberse
  // "dormido" y cualquier conexión a medias se pierde, dejando la app pegada en "cargando".
  // Detectamos el regreso a primer plano y forzamos una recarga limpia.
  const estadoApp = React.useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (siguiente) => {
      if (estadoApp.current.match(/inactive|background/) && siguiente === 'active') cargar();
      estadoApp.current = siguiente;
    });
    return () => sub.remove();
  }, [cargar]);

  const guardar = async (nuevo) => {
    const g = guardado.current;
    setData(nuevo); dataRef.current = nuevo;
    g.n++; g.ver++;
    // Copia de seguridad en el teléfono ANTES de enviar: si la app se cierra o falla la conexión, se reenvía sola
    try { await AsyncStorage.setItem('t_pend_' + taller.id, JSON.stringify(nuevo)); } catch (e0) {}
    try {
      await putState(taller.id, nuevo);
      g.fallo = false;
      try { await AsyncStorage.removeItem('t_pend_' + taller.id); } catch (e) {}
    } catch (e) {
      g.fallo = true;
      Alert.alert('⚠️ Cambios sin sincronizar', 'No se pudo guardar en el servidor (' + e.message + ').\n\nTus cambios están guardados en este teléfono y se reenviarán solos al reconectar. No desinstales la app.');
    } finally { g.n--; }
  };
  const salir = async () => { await clearSession(); navigation.reset({ index: 0, routes: [{ name: 'Login' }] }); };
  const [ajustesOpen, setAjustesOpen] = useState(false);

  const vehicles = data.vehicles || [];
  const history = data.history || [];
  const notifs = data.notifs || [];
  const cur = (data.config && data.config.currency && data.config.currency.sym) || 'Bs.';

  // Trabajos del técnico: los asignados a él y no cerrados
  const misTrabajos = vehicles.filter((v) => v.recepcion && !v.cerrada && (v.mech === me.nombre || (Array.isArray(v.mechsExtra) && v.mechsExtra.includes(me.nombre))));
  // Vehículos del cliente
  const misVehiculos = vehicles.filter((v) => (v.owner || '') === me.nombre);
  const todasCitas = data.citas || [];
  const misCitas = todasCitas.filter((c) => c.cliente === me.nombre);
  const citasPendientes = misCitas.filter((c) => c.estado === 'cotizada'); // esperan mi respuesta
  const ocupadas = todasCitas.filter((c) => c.estado !== 'rechazada' && c.estado !== 'cancelada'); // día+hora tomados
  const HORAS_CITA = ['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00'];
  const horaOcupada = (fecha, hora) => ocupadas.some((c) => c.fecha === fecha && c.hora === hora);
  const [avAbierto, setAvAbierto] = useState({});
  const miHistorial = history.filter((h) => (h.cliente || '') === me.nombre);
  const misNotifs = notifs.filter((n) => (n.owner || '') === me.nombre);
  const misCotizacionesPendientes = (data.cotizaciones || []).filter((c) => c.cliente === me.nombre && c.estado !== 'aprobada' && c.estado !== 'inactiva');
  const sinLeer = misNotifs.filter((n) => !n.read || mantVigente(n)).length;

  const fondo = esTécnico ? '#f3f5f7' : '#eef3fb'; // el cliente ve un fondo azulado
  const primerNombre = String(me.nombre || '').split(' ')[0] || '';
  const salirApp = () => {
    Alert.alert('Salir de la aplicación', '¿Cerrar TallerOS? Tu sesión seguirá abierta.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Salir', style: 'destructive', onPress: () => { try { BackHandler.exitApp(); } catch (e) {} } },
    ]);
  };
  const Header = ({ titulo, sub }) => (
    <View style={[s.top, !esTécnico && { backgroundColor: '#12203a' }, { flexDirection: 'column' }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[s.kicker, !esTécnico && { color: '#8fa3c4' }]}>{esTécnico ? 'APP DEL TÉCNICO' : 'APP DEL CLIENTE'}</Text>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          {route.params?.modoAdminOriginal ? (
            <TouchableOpacity
              onPress={() => navigation.replace('AdminHome', { me: route.params.modoAdminOriginal, talleres: talleresParam })}
              style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: esTécnico ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.15)', alignItems: 'center', justifyContent: 'center' }}
              accessibilityLabel="Volver a modo administrador"
            >
              <Text style={{ fontSize: 16 }}>🔄</Text>
            </TouchableOpacity>
          ) : null}
          <BotonAjustes color={esTécnico ? '#16191d' : '#fff'} onPress={() => setAjustesOpen(true)} />
          <TouchableOpacity onPress={salirApp} accessibilityLabel="Salir de la aplicación"
            style={{ height: 38, borderRadius: 19, paddingHorizontal: 12, backgroundColor: esTécnico ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.15)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontWeight: '800', fontSize: 12, color: esTécnico ? '#16191d' : '#fff' }}>⏻ Salir</Text>
          </TouchableOpacity>
        </View>
      </View>
      <Text style={[s.hola, { marginTop: 10 }]} numberOfLines={1} adjustsFontSizeToFit>Hola, {primerNombre || 'bienvenido'} 👋</Text>
      <Text style={[s.h1, !esTécnico && { color: '#fff' }]}>{titulo}</Text>
      {!!sub && <Text style={s.sub}>{sub}</Text>}
      {!esTécnico && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <TouchableOpacity style={[s.hbtn, { flex: 1, flexDirection: 'row', gap: 6 }]} onPress={abrirSOS} activeOpacity={0.85}>
            <Text style={[s.hbtnT, { color: '#dc2626' }]}>🆘 SOS</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.hbtn, { flex: 1, flexDirection: 'row', gap: 6 }]} onPress={abrirCita} activeOpacity={0.85}>
            <Text style={s.hbtnT}>📅 Cita</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.hbtn, { flex: 1, flexDirection: 'row', gap: 6 }]} onPress={() => setNotifOpen(true)}>
            <Text style={s.hbtnT}>🔔 Avisos</Text>
            {sinLeer ? <View style={[s.badge, { position: 'relative', top: 0, right: 0 }]}><Text style={s.badgeT}>{sinLeer}</Text></View> : null}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  if (error) {
    return (
      <View style={[s.wrap, { backgroundColor: fondo }]}><Header titulo={me.nombre || 'Bienvenido'} />
        <Text style={s.err}>{error}</Text>
        {/Token inválido|expirad/i.test(error) ? (
          <TouchableOpacity style={s.retry} onPress={salir}><Text style={{ fontWeight: '800' }}>🔑 Iniciar sesión de nuevo</Text></TouchableOpacity>
        ) : (
          <TouchableOpacity style={s.retry} onPress={cargar}><Text style={{ fontWeight: '800' }}>Reintentar</Text></TouchableOpacity>
        )}
      </View>
    );
  }

  if (loading && !data.vehicles) {
    return (
      <View style={[s.wrap, { backgroundColor: fondo, justifyContent: 'center', alignItems: 'center', padding: 30 }]}>
        <ActivityIndicator color="#F5B700" size="large" />
        <Text style={{ color: esTécnico ? '#16191d' : '#fff', fontWeight: '700', marginTop: 14, textAlign: 'center' }}>Conectando con el servidor…</Text>
        <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12.5, marginTop: 8, textAlign: 'center' }}>No cierres la app — puede tardar hasta 2 minutos la primera vez</Text>
        <Text style={{ color: esTécnico ? '#6b7480' : 'rgba(255,255,255,.7)', fontSize: 12.5, marginTop: 6, textAlign: 'center', lineHeight: 18 }}>Si es la primera vez que entras en un rato, puede tardar hasta un minuto en despertar. Espera un momento.</Text>
      </View>
    );
  }

  /* ==================== TÉCNICO ==================== */
  if (esTécnico) {
    const trabajosHechos = (data.history || []).filter((h) => h.mech === me.nombre).map((h) => ({ ...h, cobrado: !!h.honorario }));
    const misPagos = trabajosHechos.filter((h) => h.cobrado);
    const totalPagado = misPagos.reduce((a, h) => a + (+h.honorario.monto || 0), 0);
    const totalTrabajos = trabajosHechos.length;
    return (
      <View style={[s.wrap, { backgroundColor: fondo }]}>
        {toast ? (
          <View style={s.toastWrap} pointerEvents="none">
            <View style={s.toastBox}><Text style={s.toastT}>{toast}</Text></View>
          </View>
        ) : null}
        <Header titulo={tecTab === 'pagos' ? 'Mis pagos' : 'Mis trabajos'} sub={`${misTrabajos.length} activo(s) · ${taller ? taller.nombre : ''}`} />
        {loading && !data.vehicles ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fdf3e0', padding: 10, marginHorizontal: 14, marginBottom: 10, borderRadius: 10 }}>
            <ActivityIndicator color="#b45309" size="small" />
            <Text style={{ color: '#b45309', fontWeight: '700', fontSize: 12, flex: 1 }}>Actualizando datos… puede tardar hasta 2 minutos si el servidor estaba dormido. No cierres la app.</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10 }}>
          {[['trabajos', '🔧 Trabajos'], ['pagos', '💵 Mis pagos']].map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => setTecTab(k)} style={[{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', backgroundColor: tecTab === k ? '#16191d' : '#e7ebef' }]}>
              <Text style={{ fontWeight: '800', color: tecTab === k ? '#fff' : '#6b7480', fontSize: 13 }}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {tecTab === 'pagos' ? (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refrescando} onRefresh={cargarManual} />}>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
              <View style={{ flex: 1, backgroundColor: '#0F6E56', borderRadius: 14, padding: 16 }}>
                <Text style={{ color: '#b6e5d7', fontSize: 12, fontWeight: '700' }}>Total ganado</Text>
                <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 4 }}>{cur} {totalPagado.toLocaleString('es-VE')}</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: '#16191d', borderRadius: 14, padding: 16 }}>
                <Text style={{ color: '#9aa3ad', fontSize: 12, fontWeight: '700' }}>Trabajos hechos</Text>
                <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 4 }}>{totalTrabajos}</Text>
              </View>
            </View>
            <Text style={[s.label2 || {}, { fontSize: 14, fontWeight: '800', color: '#16191d', marginBottom: 10 }]}>Trabajos hechos</Text>
            {trabajosHechos.length ? trabajosHechos.map((h, i) => (
              <View key={i} style={s.pagoCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '800', color: '#16191d' }}>{h.veh}{h.numOrden ? ' · OS' + String(h.numOrden).padStart(4, '0') : ''}</Text>
                  {h.cobrado ? <Text style={{ fontWeight: '800', color: '#0F6E56' }}>{cur} {(+h.honorario.monto).toLocaleString('es-VE')}</Text> : null}
                </View>
                <Text style={s.muted}>{h.trabajo}</Text>
                {h.cobrado ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <View style={{ backgroundColor: '#e8f6ec', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: '#0F6E56', fontWeight: '800', fontSize: 11 }}>✅ Cobrado</Text></View>
                    <Text style={s.muted}>{h.honorario.fecha} · {h.honorario.pct}% de lo cobrado</Text>
                  </View>
                ) : (
                  <View style={{ backgroundColor: '#fdf3e0', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start', marginTop: 4 }}><Text style={{ color: '#b45309', fontWeight: '800', fontSize: 11 }}>⏳ Pendiente de pago</Text></View>
                )}
              </View>
            )) : <Text style={s.muted}>Aún no tienes trabajos hechos registrados.</Text>}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
            refreshControl={<RefreshControl refreshing={refrescando} onRefresh={cargarManual} />}>
            {misTrabajos.length ? misTrabajos.map((v, i) => (
              <View key={v.id}>
                {v.mech !== me.nombre ? <Text style={[s.muted, { marginLeft: 4, marginBottom: 4 }]}>🤝 Eres ayudante en este trabajo · técnico principal: {v.mech || '—'}</Text> : null}
                <TrabajoCard v={v} i={i} tallerId={taller.id} cliente={(data.clients || []).find((c) => c.n === v.owner)} abierto={abierto === v.id}
                  onToggle={() => setAbierto(abierto === v.id ? null : v.id)}
                  data={data} guardar={guardar} me={me} cur={cur} onTerminado={() => setToast('✅ Trabajo marcado como terminado')} />
              </View>
            )) : <Text style={s.muted}>No tienes trabajos asignados ahora mismo.</Text>}
          </ScrollView>
        )}
        <AjustesModal visible={ajustesOpen} onClose={() => setAjustesOpen(false)} onCerrarSesion={salir} />
      </View>
    );
  }

  /* ==================== CLIENTE ==================== */
  const enTaller = misVehiculos.filter((v) => v.recepcion && !v.cerrada);
  const marcarLeidas = async () => {
    // Marca localmente y usa el endpoint que no requiere permiso de escritura
    setData({ ...data, notifs: (data.notifs || []).map((n) => (n.owner === me.nombre && !mantVigente(n) ? { ...n, read: true } : n)) });
    try { await api('/api/state/mis-notifs-leidas?taller=' + taller.id, { method: 'POST' }); } catch (e) { /* silencioso */ }
  };
  const responderAtencion = async (veh, avance, autorizado) => {
    // Actualiza localmente
    const vehicles = (data.vehicles || []).map((x) => {
      if (x.id !== veh.id) return x;
      return { ...x, advances: (x.advances || []).map((a) => (a === avance || (a.t === avance.t && a.m === avance.m) ? { ...a, respondido: true, autorizado } : a)) };
    });
    setData({ ...data, vehicles });
    try { await api('/api/state/mi-autorizacion?taller=' + taller.id, { method: 'POST', body: JSON.stringify({ vehId: veh.id, texto: avance.m, autorizado }) }); } catch (e) { /* silencioso */ }
    Alert.alert(autorizado ? 'Autorizado' : 'Denegado', autorizado ? 'El taller puede proceder con el trabajo.' : 'Se notificó al taller que no autorizas el trabajo.');
  };

  // ===== AUXILIO VIAL =====
  const abrirSOS = () => {
    setSosVeh(misVehiculos.length === 1 ? misVehiculos[0] : null);
    setSosDesc(''); setSosUbi(''); setSosCoords(null); setSosOpen(true);
  };
  const tomarUbicacion = async () => {
    setSosGPS(true);
    try {
      let Location = null;
      try { Location = require('expo-location'); } catch (e) { Location = null; }
      if (!Location || !Location.requestForegroundPermissionsAsync) {
        Alert.alert('Ubicación no disponible', 'Escribe la dirección manualmente.'); setSosGPS(false); return;
      }
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { Alert.alert('Permiso denegado', 'Activa el permiso de ubicación o escribe la dirección.'); setSosGPS(false); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { latitude, longitude } = pos.coords;
      setSosCoords({ lat: latitude, lng: longitude });
      if (!sosUbi.trim()) setSosUbi('Ubicación GPS: ' + latitude.toFixed(5) + ', ' + longitude.toFixed(5));
      Alert.alert('Ubicación tomada', 'Se adjuntó tu ubicación actual.');
    } catch (e) {
      Alert.alert('No se pudo obtener', 'Escribe la dirección manualmente.');
    }
    setSosGPS(false);
  };
  const enviarSOS = async () => {
    if (!sosDesc.trim()) { Alert.alert('Falta', 'Describe qué le pasó al vehículo.'); return; }
    if (misVehiculos.length > 1 && !sosVeh) { Alert.alert('Falta', 'Selecciona el vehículo.'); return; }
    if (!sosUbi.trim() && !sosCoords) { Alert.alert('Falta la ubicación', 'Escribe dónde estás o adjunta tu ubicación.'); return; }
    setSosEnviando(true);
    const v = sosVeh || misVehiculos[0] || {};
    try {
      await api('/api/state/sos?taller=' + taller.id, {
        method: 'POST',
        body: JSON.stringify({
          vehId: v.id || null, vehiculo: v.model || '', placa: v.plate || '',
          descripcion: sosDesc.trim(), ubicacionTexto: sosUbi.trim(),
          lat: sosCoords ? sosCoords.lat : null, lng: sosCoords ? sosCoords.lng : null,
          telefono: ((data.clients || []).find((c) => c.n === me.nombre) || {}).tel || '',
        }),
      });
      setSosOpen(false); setSosEnviando(false);
      Alert.alert('Auxilio solicitado 🚨', 'El taller recibió tu solicitud y verá tu ubicación. Te contactarán pronto.');
      cargar();
    } catch (e) {
      setSosEnviando(false);
      Alert.alert('No se pudo enviar', (e && e.message) || 'Revisa tu conexión e intenta de nuevo.');
    }
  };
  const abrirCita = () => {
    setCitaPaso(1); setCitaFecha(null); setCitaHora(null); setCitaServicio('');
    setCitaObs(''); setCitaVeh(misVehiculos.length === 1 ? misVehiculos[0] : null); setCitaOpen(true);
  };
  const enviarCita = async () => {
    if (!citaFecha || !citaHora) { Alert.alert('Falta', 'Elige la fecha y la hora.'); return; }
    if (!citaServicio) { Alert.alert('Falta', 'Elige el tipo de servicio.'); return; }
    setCitaEnviando(true);
    const v = citaVeh || misVehiculos[0] || {};
    try {
      await api('/api/state/cita?taller=' + taller.id, {
        method: 'POST',
        body: JSON.stringify({
          fecha: citaFecha, hora: citaHora, servicio: citaServicio, observaciones: citaObs.trim(),
          vehId: v.id || null, vehiculo: v.model || '', placa: v.plate || '',
        }),
      });
      setCitaOpen(false); setCitaEnviando(false);
      Alert.alert('Cita solicitada 📅', 'El taller revisará tu solicitud y te enviará una cotización. Te avisaremos aquí.');
      cargar();
    } catch (e) {
      setCitaEnviando(false);
      Alert.alert('No se pudo agendar', (e && e.message) || 'Revisa tu conexión e intenta de nuevo.');
    }
  };
  const responderCita = async (cita, aceptada) => {
    try {
      await api('/api/state/cita-responder?taller=' + taller.id, { method: 'POST', body: JSON.stringify({ id: cita.id, aceptada }) });
      setCitaVer(null);
      Alert.alert(aceptada ? '¡Cita confirmada! ✅' : 'Cita rechazada', aceptada ? 'Tu cita quedó agendada para el ' + cita.fecha + ' a las ' + cita.hora + '.' : 'Se notificó al taller que no aceptas la cotización.');
      cargar();
    } catch (e) { Alert.alert('Error', (e && e.message) || 'No se pudo responder.'); }
  };
  const aprobarCotizacion = async (cot) => {
    try {
      await api('/api/state/cotizacion-aprobar?taller=' + taller.id, { method: 'POST', body: JSON.stringify({ id: cot.id, aprobada: true }) });
    } catch (e) { Alert.alert('No se pudo aprobar', (e && e.message) || 'Revisa tu conexión e intenta de nuevo.'); return; }
    setCotizaVer(null);
    Alert.alert('¡Cotización aprobada! ✅', 'El taller ya puede proceder con el trabajo.');
    cargar();
  };
  return (
    <View style={[s.wrap, { backgroundColor: fondo }]}>
      <Header titulo={enTaller.length > 1 ? 'Mis vehículos' : 'Mi vehículo'} sub={taller ? taller.nombre : ''} />
      {loading && !data.vehicles ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fdf3e0', padding: 10, marginHorizontal: 14, marginTop: 10, borderRadius: 10 }}>
          <ActivityIndicator color="#b45309" size="small" />
          <Text style={{ color: '#b45309', fontWeight: '700', fontSize: 12, flex: 1 }}>Actualizando datos… puede tardar hasta 2 minutos si el servidor estaba dormido. No cierres la app.</Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refrescando} onRefresh={cargarManual} />}>

        {sinLeer ? (
          <TouchableOpacity style={s.avisoBar} onPress={() => setNotifOpen(true)}>
            <Text style={s.avisoBarT}>🔔 Tienes {sinLeer} aviso(s) nuevo(s) — toca para ver</Text>
          </TouchableOpacity>
        ) : null}

        {citasPendientes.map((c) => (
          <TouchableOpacity key={c.id} style={s.citaAviso} onPress={() => setCitaVer(c)}>
            <Text style={{ fontSize: 24 }}>💰</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: '#166534', fontSize: 14 }}>Cotización lista para tu cita</Text>
              <Text style={{ color: '#3a4048', fontSize: 12.5, marginTop: 2 }}>{c.servicio} · {c.fecha} {c.hora} · {cur} {(+c.monto || 0).toLocaleString('es-VE')} — toca para revisar</Text>
            </View>
          </TouchableOpacity>
        ))}

        {misCotizacionesPendientes.map((c) => (
          <TouchableOpacity key={c.id} style={s.citaAviso} onPress={() => setCotizaVer(c)}>
            <Text style={{ fontSize: 24 }}>🧾</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: '#166534', fontSize: 14 }}>Tienes una cotización por aprobar</Text>
              <Text style={{ color: '#3a4048', fontSize: 12.5, marginTop: 2 }}>{c.vehiculo || ''} · {cur} {(+c.monto || 0).toLocaleString('es-VE')} — toca para revisar</Text>
            </View>
          </TouchableOpacity>
        ))}

        {/* Varios vehículos: primero una lista con el estado de cada uno; al tocar uno se abre el detalle completo */}
        {enTaller.length > 1 && !enTaller.some((x) => x.id === verVehId) ? (
          <View>
            <View style={s.heroCard}>
              <Text style={s.heroLbl}>EN ESTE TALLER</Text>
              <Text style={[s.heroModel, { marginTop: 4 }]}>Tienes {enTaller.length} vehículos</Text>
              <Text style={[s.heroLbl, { marginTop: 6 }]}>
                {enTaller.filter((x) => x.mech && x.status === 'rep').length} en reparación · {enTaller.filter((x) => !x.mech).length} sin asignar a un mecánico
              </Text>
            </View>
            <Text style={[s.secTitle, { marginBottom: 8 }]}>Toca un vehículo para ver sus detalles</Text>
            {enTaller.map((x) => {
              const stx = STATUS[x.status] || STATUS.espera;
              const sinAsignar = !x.mech;
              const etiqueta = sinAsignar ? 'En recepción · sin asignar' : stx.l;
              return (
                <TouchableOpacity key={x.id} activeOpacity={0.85} style={[s.heroCard, { marginBottom: 12 }]} onPress={() => setVerVehId(x.id)}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={s.heroPlate}>{x.plate}</Text>
                    <View style={[s.pill, { backgroundColor: sinAsignar ? '#eef0f2' : stx.bg }]}><Text style={[s.pillT, { color: sinAsignar ? '#64748B' : stx.c }]}>● {etiqueta}</Text></View>
                  </View>
                  <Text style={s.heroModel}>{x.model}</Text>
                  {sinAsignar ? (
                    <Text style={[s.heroLbl, { marginTop: 4 }]}>Aún no tiene mecánico asignado. Te avisaremos cuando comience el trabajo.</Text>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2 }}>
                      <Text style={[s.heroPct, { fontSize: 26 }]}>{x.progress || 0}%</Text>
                      <View style={s.heroBar}><View style={[s.heroFill, { width: (x.progress || 0) + '%' }]} /></View>
                    </View>
                  )}
                  <Text style={[s.heroLbl, { marginTop: 10 }]}>🔧 {x.mech || 'Por asignar'}{(x.mechsExtra || []).length ? ' + ' + x.mechsExtra.join(', ') : ''}{x.motivo ? ' · ' + x.motivo : ''}</Text>
                  <Text style={{ color: '#F5B700', fontWeight: '800', fontSize: 12.5, marginTop: 8 }}>Toca para ver más detalles →</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {enTaller.length > 1 && enTaller.some((x) => x.id === verVehId) ? (
          <TouchableOpacity onPress={() => setVerVehId(null)} style={{ marginBottom: 10 }}>
            <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 14 }}>← Mis vehículos ({enTaller.length})</Text>
          </TouchableOpacity>
        ) : null}

        {enTaller.length ? (enTaller.length > 1 ? enTaller.filter((x) => x.id === verVehId) : enTaller).map((v) => {
          const st = STATUS[v.status] || STATUS.espera;
          const hist = miHistorial.find((h) => h.vehId === v.id);
          return (
            <View key={v.id}>
              {/* Tarjeta oscura principal */}
              <TouchableOpacity activeOpacity={0.9} style={s.heroCard} onPress={() => setDetOculto((p) => ({ ...p, [v.id]: !p[v.id] }))}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={s.heroPlate}>{v.plate}</Text>
                  <View style={[s.pill, { backgroundColor: st.bg }]}><Text style={[s.pillT, { color: st.c }]}>● {st.l}</Text></View>
                </View>
                <Text style={s.heroModel}>{v.model}</Text>
                <Text style={s.heroLbl}>Progreso de la reparación</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={s.heroPct}>{v.progress || 0}%</Text>
                  <View style={s.heroBar}><View style={[s.heroFill, { width: (v.progress || 0) + '%' }]} /></View>
                </View>
                <View style={{ flexDirection: 'row', gap: 26, marginTop: 16 }}>
                  <View><Text style={s.heroLbl}>Entrega estimada</Text><Text style={s.heroVal}>{v.entrega || 'Por confirmar'}</Text></View>
                  <View><Text style={s.heroLbl}>Costo estimado</Text><Text style={[s.heroVal, { color: '#F5B700' }]}>{cur} {(+v.cost || 0).toLocaleString('es-VE')}</Text></View>
                </View>
                <View style={{ flexDirection: 'row', gap: 26, marginTop: 14 }}>
                  <View><Text style={s.heroLbl}>Fecha de ingreso</Text><Text style={s.heroVal}>{fechaCorta(v.ingreso)}</Text></View>
                  <View style={{ flex: 1 }}><Text style={s.heroLbl}>Último avance</Text><Text style={s.heroVal} numberOfLines={1}>{(v.advances || []).length ? ((v.advances.filter(avVisibleCliente).slice(-1)[0] || {}).ago || (v.advances.filter(avVisibleCliente).slice(-1)[0] || {}).t || 'Sin avances') : 'Sin avances'}</Text></View>
                </View>
                <Text style={{ color: '#F5B700', fontWeight: '800', fontSize: 12.5, marginTop: 10 }}>{detOculto[v.id] ? '▾ Toca para ver más detalles' : '▴ Toca para ocultar'}</Text>
                <Text style={[s.heroLbl, { marginTop: 12 }]}>🔧 Técnico: {v.mech || 'por asignar'}{(v.mechsExtra || []).length ? ' + ' + v.mechsExtra.join(', ') : ''}</Text>
              </TouchableOpacity>

              {/* Técnico asignado + seguimiento */}
              {detOculto[v.id] ? null : <View style={s.card}>
                <Text style={s.cardH}>Técnico asignado</Text>
                <Text style={s.cardTxt}>{v.mech || 'Por asignar'}{(v.mechsExtra || []).length ? ' + ' + v.mechsExtra.join(', ') : ''}{v.motivo ? ' · ' + v.motivo : ''}</Text>

                <Text style={[s.cardH, { marginTop: 16 }]}>{avDetalle[v.id] ? 'Avisos del taller' : 'Último aviso del taller'}</Text>
                {(() => {
                  const avsCli = (v.advances || []).map((a, k) => ({ a, k })).filter(({ a }) => avVisibleCliente(a));
                  if (!avsCli.length) return <Text style={s.muted}>Por ahora no hay avisos. Cuando el taller te notifique un avance, aparecerá aquí.</Text>;
                  // Lo más nuevo SIEMPRE arriba (por fecha; si no hay fecha, por orden de llegada)
                  const ordenados = [...avsCli].sort((x, y) => ((y.a.at || 0) - (x.a.at || 0)) || (y.k - x.k));
                  const todos = !!avDetalle[v.id];
                  const lista = todos ? ordenados : ordenados.slice(0, 1);
                  const filas = lista.map(({ a, k }, pos) => {
                    const clave = v.id + '-' + k;
                    const pendResp = a.type === 'atencion' && !a.respondido;
                    const fotos = fotosDe(a);
                    return (
                      <View key={clave} style={{ borderBottomWidth: 1, borderColor: '#f1f3f5', paddingVertical: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <View style={[s.timeIcon, { backgroundColor: a.type === 'nota' ? '#e9f0fe' : a.type === 'atencion' ? '#fdecec' : '#fdf1e1' }]}>
                            <Text style={{ fontSize: 14 }}>{a.type === 'nota' ? '📝' : a.type === 'atencion' ? '⚠️' : '🔧'}</Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.timeT}>{a.t}</Text>
                            <Text style={s.timeM}>{a.at ? '🕒 ' + fmtFH(a.at) : (a.ago || '')}{pendResp ? ' · ⚠️ Requiere tu respuesta' : ''}</Text>
                          </View>
                          {pos === 0 ? <View style={{ backgroundColor: '#16A34A', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}><Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>NUEVO</Text></View> : null}
                        </View>
                        <View style={{ marginTop: 8, paddingLeft: 4 }}>
                          {a.m ? <Text style={s.timeM}>{a.m}</Text> : null}
                          {fotos.length > 1 ? <Text style={{ fontSize: 12, color: '#2563EB', fontWeight: '700', marginBottom: 4 }}>📷 {fotos.length} fotos de este avance (la más reciente primero)</Text> : null}
                          {[...fotos.map((u, fi) => ({ u, fi }))].reverse().map(({ u, fi }) => (
                            <View key={fi}>
                              <TouchableOpacity onPress={() => setFotoAmpliada(u)}><Image source={{ uri: u }} style={s.timeFoto} /><Text style={s.verFoto}>👁 Toca para ampliar{fotos.length > 1 ? ' (' + (fi + 1) + '/' + fotos.length + ')' : ''}</Text></TouchableOpacity>
                              {a.fotosTxt && a.fotosTxt[fi] ? <Text style={{ fontSize: 12.5, color: '#3a4048', marginBottom: 6 }}>💬 {a.fotosTxt[fi]}</Text> : null}
                            </View>
                          ))}
                          {a.video ? (
                            <TouchableOpacity onPress={() => a.video && Linking.openURL(a.video).catch(() => Alert.alert('No se pudo abrir', 'Intenta de nuevo.'))}>
                              <View>
                                <Image source={{ uri: a.videoThumb || a.video }} style={s.timeFoto} />
                                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                                  <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,.55)', alignItems: 'center', justifyContent: 'center' }}>
                                    <Text style={{ fontSize: 16, color: '#fff' }}>▶</Text>
                                  </View>
                                </View>
                              </View>
                              <Text style={s.verFoto}>▶ Toca para ver el video</Text>
                            </TouchableOpacity>
                          ) : null}
                          {a.type === 'atencion' && !a.respondido ? (
                            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                              <TouchableOpacity style={s.autBtn} onPress={() => responderAtencion(v, a, true)}><Text style={s.autBtnT}>✓ Autorizar</Text></TouchableOpacity>
                              <TouchableOpacity style={[s.autBtn, { backgroundColor: '#dc2626' }]} onPress={() => responderAtencion(v, a, false)}><Text style={s.autBtnT}>✕ Denegar</Text></TouchableOpacity>
                            </View>
                          ) : a.type === 'atencion' && a.respondido ? (
                            <Text style={[s.timeM, { color: a.autorizado ? '#16A34A' : '#dc2626', fontWeight: '700', marginTop: 4 }]}>{a.autorizado ? '✓ Autorizado por ti' : '✕ Denegado por ti'}</Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  });
                  return (
                    <View>
                      {filas}
                      {ordenados.length > 1 ? (
                        <TouchableOpacity onPress={() => setAvDetalle({ ...avDetalle, [v.id]: !todos })} activeOpacity={0.85} style={{ marginTop: 10, backgroundColor: '#f1f4f8', borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
                          <Text style={{ fontWeight: '800', color: '#1D4ED8', fontSize: 13.5 }}>{todos ? '▴ Ocultar el detalle' : '📋 Ver detalle de los avances (' + ordenados.length + ')'}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })()}
              </View>}

              {hist && +hist.saldo > 0 ? (
                <View style={[s.card, { borderColor: '#f3d79a', backgroundColor: '#fffaf0' }]}>
                  <Text style={s.cardH}>Saldo pendiente</Text>
                  <Text style={[s.heroVal, { color: '#D97706', fontSize: 20 }]}>{cur} {(+hist.saldo).toLocaleString('es-VE')}</Text>
                </View>
              ) : null}

              <TouchableOpacity style={s.actaBtn} onPress={() => Alert.alert('Acta de recepción', '¿Cómo quieres verla?', [{ text: '📤 Compartir PDF', onPress: () => compartirActaPDF(taller.id, v, 'acta') }, { text: '🌐 Ver en el navegador', onPress: () => abrirEnNavegador(taller.id, v, 'acta') }, { text: 'Cancelar', style: 'cancel' }])}>
                <Text style={s.actaBtnT}>📄 Acta de recepción (PDF)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.actaBtn, { marginTop: 8, backgroundColor: v.status === 'ent' ? '#2563EB' : '#9aa3ad' }]}
                onPress={() => {
                  if (v.status !== 'ent') {
                    Alert.alert('Acta completa aún no disponible', v.status === 'term'
                      ? 'El trabajo está listo. Podrás ver el acta completa con los trabajos realizados una vez registrado el pago en el taller.'
                      : 'Verás el acta completa con los trabajos realizados cuando el trabajo esté terminado y pagado. Mientras tanto puedes ver el acta de recepción y los avances del técnico.');
                    return;
                  }
                  compartirActaPDF(taller.id, v, 'trabajo');
                }}>
                <Text style={s.actaBtnT}>{v.status === 'ent' ? '📋 Acta completa con trabajos realizados (PDF)' : '🔒 Acta completa (disponible al pagar)'}</Text>
              </TouchableOpacity>
            </View>
          );
        }) : <Text style={s.muted}>No tienes vehículos en el taller ahora mismo.</Text>}

        {/* Mis vehículos registrados: el cliente puede agregar los suyos (varios) cuando quiera */}
        <Text style={[s.secTitle, { marginTop: 18 }]}>Mis vehículos registrados</Text>
        {misVehiculos.length ? misVehiculos.map((v) => (
          <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 12, padding: 12, marginTop: 8, borderWidth: 1, borderColor: '#eceff3' }}>
            <Text style={{ fontSize: 24 }}>🚗</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', fontSize: 14, color: '#16191d' }}>{v.model || ((v.marca || '') + ' ' + (v.modelo || ''))}</Text>
              <Text style={{ fontSize: 12, color: '#6b7480', marginTop: 2 }}>{v.plate}{v.color ? ' · ' + v.color : ''}{v.tipoVeh ? ' · ' + v.tipoVeh : ''}</Text>
            </View>
          </View>
        )) : <Text style={s.muted}>Aún no has registrado ningún vehículo.</Text>}
        <TouchableOpacity onPress={() => setVehModal(true)} style={{ backgroundColor: '#F5B700', borderRadius: 12, padding: 13, marginTop: 10 }}>
          <Text style={{ textAlign: 'center', fontWeight: '900', fontSize: 14, color: '#16191d' }}>➕ Agregar vehículo</Text>
        </TouchableOpacity>
        <PreguntaVehiculo visible={vehPregunta} onSi={() => cerrarPregunta(true)} onNo={() => cerrarPregunta(false)} />
        <ModalMiVehiculo visible={vehModal} marcas={data && data.config && data.config.marcas} onClose={() => setVehModal(false)} onSaved={() => { setVehModal(false); cargar(); }} />

        {/* Historial */}
        <Text style={[s.secTitle, { marginTop: 18 }]}>Mi historial</Text>
        {miHistorial.length ? (() => {
          const porPlaca = {};
          miHistorial.forEach((h) => { const k = normPlaca(h.placa) || h.vehId; (porPlaca[k] = porPlaca[k] || []).push(h); });
          return Object.keys(porPlaca).map((k) => {
            const lista = porPlaca[k];
            const h0 = lista[0];
            const debe = lista.some((h) => +h.saldo > 0);
            return (
              <TouchableOpacity key={k} style={s.card} activeOpacity={0.8} onPress={() => setHistPlaca(h0.placa || k)}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={s.cardH}>{h0.veh} · {h0.placa}</Text>
                  <Text style={[s.pillT, { color: debe ? '#D97706' : '#16A34A' }]}>{debe ? 'Con saldo' : 'Pagado ✓'}</Text>
                </View>
                <Text style={s.cardTxt}>{lista.length} visita{lista.length !== 1 ? 's' : ''} al taller · última: {h0.fecha}</Text>
                <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12.5, marginTop: 6 }}>Toca para ver el historial →</Text>
              </TouchableOpacity>
            );
          });
        })() : <Text style={s.muted}>Aún no tienes servicios registrados.</Text>}
        <HistorialVehiculo visible={!!histPlaca} onClose={() => setHistPlaca(null)} placa={histPlaca} history={miHistorial} vehicles={[]} tallerId={taller.id} cur={cur} esCliente />
      </ScrollView>

      {/* Panel de notificaciones */}
      {/* ===== AUXILIO VIAL ===== */}
      <ModalKB visible={citaOpen} transparent animationType="slide" onRequestClose={() => setCitaOpen(false)}>
        <View style={s.modalWrap}>
          <View style={s.modalCard}>
            <View style={s.modalHead}>
              <Text style={s.modalTitle}>📅 Agendar cita — Paso {citaPaso} de 2</Text>
              <TouchableOpacity onPress={() => setCitaOpen(false)}><Text style={{ fontSize: 22, color: '#6b7480' }}>✕</Text></TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }}>
              {citaPaso === 1 ? (
                <>
                  <Text style={s.citaLabel}>Elige el día</Text>
                  <CalendarioCita valor={citaFecha} bloqueados={data.diasBloqueados || []} onSelect={(f) => { setCitaFecha(f); setCitaHora(null); }} />
                  {citaFecha ? (
                    <>
                      <Text style={s.citaLabel}>Horas disponibles — {citaFecha}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {HORAS_CITA.map((h) => {
                          const ocup = horaOcupada(citaFecha, h);
                          const sel = citaHora === h;
                          return (
                            <TouchableOpacity key={h} disabled={ocup} onPress={() => setCitaHora(h)}
                              style={[s.horaChip, ocup && s.horaOcupada, sel && s.horaSel]}>
                              <Text style={[s.horaChipT, ocup && { color: '#9aa3ad' }, sel && { color: '#fff' }]}>{h}{ocup ? ' 🔒' : ''}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={{ fontSize: 11, color: '#9aa3ad', marginTop: 8 }}>🔒 = ya reservado por otro cliente</Text>
                    </>
                  ) : null}
                  <TouchableOpacity style={[s.citaBtn, (!citaFecha || !citaHora) && { opacity: 0.5 }]} disabled={!citaFecha || !citaHora} onPress={() => setCitaPaso(2)}>
                    <Text style={s.citaBtnT}>Siguiente →</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {misVehiculos.length > 1 ? (
                    <>
                      <Text style={s.citaLabel}>¿Para cuál vehículo?</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {misVehiculos.map((v) => (
                          <TouchableOpacity key={v.id} onPress={() => setCitaVeh(v)} style={[s.horaChip, citaVeh && citaVeh.id === v.id && s.horaSel]}>
                            <Text style={[s.horaChipT, citaVeh && citaVeh.id === v.id && { color: '#fff' }]}>{v.model} · {v.plate}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : null}
                  <Text style={s.citaLabel}>Tipo de servicio</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {SERVICIOS_CITA.map((sv) => (
                      <TouchableOpacity key={sv} onPress={() => setCitaServicio(sv)} style={[s.horaChip, citaServicio === sv && s.horaSel]}>
                        <Text style={[s.horaChipT, citaServicio === sv && { color: '#fff' }]}>{sv}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={s.citaLabel}>Observaciones (opcional)</Text>
                  <TextInput style={s.citaInput} value={citaObs} onChangeText={setCitaObs} multiline placeholder="Cuéntanos más sobre lo que necesitas…" placeholderTextColor="#9aa3ad" />
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                    <TouchableOpacity style={[s.citaBtn, { flex: 0, paddingHorizontal: 20, backgroundColor: '#eef0f2' }]} onPress={() => setCitaPaso(1)}>
                      <Text style={[s.citaBtnT, { color: '#3a4048' }]}>← Atrás</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.citaBtn, { flex: 1 }, citaEnviando && { opacity: 0.6 }]} disabled={citaEnviando} onPress={enviarCita}>
                      <Text style={s.citaBtnT}>{citaEnviando ? 'Enviando…' : 'Solicitar cita'}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </ModalKB>

      <ModalKB visible={!!citaVer} transparent animationType="slide" onRequestClose={() => setCitaVer(null)}>
        <View style={s.modalWrap}>
          <View style={s.modalCard}>
            <View style={s.modalHead}>
              <Text style={s.modalTitle}>💰 Cotización de tu cita</Text>
              <TouchableOpacity onPress={() => setCitaVer(null)}><Text style={{ fontSize: 22, color: '#6b7480' }}>✕</Text></TouchableOpacity>
            </View>
            {citaVer ? (
              <ScrollView style={{ maxHeight: 460 }}>
                <View style={s.cotizaFila}><Text style={s.cotizaK}>Servicio</Text><Text style={s.cotizaV}>{citaVer.servicio}</Text></View>
                <View style={s.cotizaFila}><Text style={s.cotizaK}>Vehículo</Text><Text style={s.cotizaV}>{citaVer.vehiculo} {citaVer.placa ? '· ' + citaVer.placa : ''}</Text></View>
                <View style={s.cotizaFila}><Text style={s.cotizaK}>Fecha</Text><Text style={s.cotizaV}>{citaVer.fecha} · {citaVer.hora}</Text></View>
                {citaVer.observaciones ? <View style={s.cotizaFila}><Text style={s.cotizaK}>Notas</Text><Text style={s.cotizaV}>{citaVer.observaciones}</Text></View> : null}
                <Text style={[s.citaLabel, { marginTop: 14 }]}>Repuestos y trabajos</Text>
                {(citaVer.repuestos || []).length ? (citaVer.repuestos || []).map((r, i) => (
                  <View key={i} style={s.repuestoFila}>
                    <Text style={{ flex: 1, color: '#3a4048' }}>{r.n}</Text>
                    <Text style={{ fontWeight: '700', color: '#16191d' }}>{cur} {(+r.p || 0).toLocaleString('es-VE')}</Text>
                  </View>
                )) : <Text style={s.muted}>Sin repuestos detallados.</Text>}
                <View style={s.totalFila}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#16191d' }}>TOTAL</Text>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: '#0F6E56' }}>{cur} {(+citaVer.monto || 0).toLocaleString('es-VE')}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                  <TouchableOpacity style={[s.citaBtn, { flex: 1, backgroundColor: '#dc2626' }]} onPress={() => responderCita(citaVer, false)}>
                    <Text style={s.citaBtnT}>Rechazar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.citaBtn, { flex: 1, backgroundColor: '#16a34a' }]} onPress={() => responderCita(citaVer, true)}>
                    <Text style={s.citaBtnT}>Aceptar cita</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </ModalKB>

      <ModalKB visible={!!cotizaVer} transparent animationType="slide" onRequestClose={() => setCotizaVer(null)}>
        <View style={s.modalWrap}>
          <View style={s.modalCard}>
            <View style={s.modalHead}>
              <Text style={s.modalTitle}>🧾 Cotización</Text>
              <TouchableOpacity onPress={() => setCotizaVer(null)}><Text style={{ fontSize: 22, color: '#6b7480' }}>✕</Text></TouchableOpacity>
            </View>
            {cotizaVer ? (
              <ScrollView style={{ maxHeight: 460 }}>
                {cotizaVer.num ? <View style={s.cotizaFila}><Text style={s.cotizaK}>N°</Text><Text style={s.cotizaV}>P-{String(cotizaVer.num).padStart(6, '0')}</Text></View> : null}
                {cotizaVer.vehiculo ? <View style={s.cotizaFila}><Text style={s.cotizaK}>Vehículo</Text><Text style={s.cotizaV}>{cotizaVer.vehiculo} {cotizaVer.placa ? '· ' + cotizaVer.placa : ''}</Text></View> : null}
                <Text style={[s.citaLabel, { marginTop: 14 }]}>Servicios y repuestos</Text>
                {(cotizaVer.items || []).length ? (cotizaVer.items || []).map((r, i) => (
                  <View key={i} style={s.repuestoFila}>
                    <Text style={{ flex: 1, color: '#3a4048' }}>{r.tipo === 'repuesto' ? '🔩' : '🔧'} {r.n}</Text>
                    <Text style={{ fontWeight: '700', color: '#16191d' }}>{cur} {(+r.p || 0).toLocaleString('es-VE')}</Text>
                  </View>
                )) : <Text style={s.muted}>Sin ítems detallados.</Text>}
                <View style={s.totalFila}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#16191d' }}>TOTAL</Text>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: '#0F6E56' }}>{cur} {(+cotizaVer.monto || 0).toLocaleString('es-VE')}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                  <TouchableOpacity style={[s.citaBtn, { flex: 1, backgroundColor: '#16a34a' }]} onPress={() => aprobarCotizacion(cotizaVer)}>
                    <Text style={s.citaBtnT}>✅ Aprobar cotización</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </ModalKB>

      <AjustesModal visible={ajustesOpen} onClose={() => setAjustesOpen(false)} onCerrarSesion={salir} />

      <ModalKB visible={sosOpen} transparent animationType="slide" onRequestClose={() => setSosOpen(false)}>
        <View style={s.mantWrap}><View style={[s.mantCard, { maxHeight: '92%' }]}>
          <ScrollView>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ fontSize: 26 }}>🚨</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.mantTit}>Solicitar auxilio vial</Text>
                <Text style={s.mantSub}>El taller recibirá tu solicitud de inmediato.</Text>
              </View>
              <TouchableOpacity onPress={() => setSosOpen(false)}><Text style={{ fontSize: 22, color: '#6b7480' }}>✕</Text></TouchableOpacity>
            </View>

            <View style={s.sosDatos}>
              <Text style={s.sosDato}><Text style={s.sosDatoL}>Cliente: </Text>{me.nombre}</Text>
              <Text style={s.sosDato}><Text style={s.sosDatoL}>Fecha: </Text>{new Date().toLocaleDateString('es-VE')}</Text>
              <Text style={s.sosDato}><Text style={s.sosDatoL}>Hora: </Text>{new Date().toTimeString().slice(0, 5)}</Text>
            </View>

            {misVehiculos.length > 1 ? (
              <>
                <Text style={s.mantLbl}>¿Cuál vehículo? *</Text>
                {misVehiculos.map((v) => (
                  <TouchableOpacity key={v.id} style={[s.sosVeh, sosVeh && sosVeh.id === v.id && s.sosVehOn]} onPress={() => setSosVeh(v)}>
                    <Text style={[s.sosVehT, sosVeh && sosVeh.id === v.id && { fontWeight: '800' }]}>{v.model}</Text>
                    <Text style={s.sosVehS}>{v.plate}{v.color ? ' · ' + v.color : ''}</Text>
                  </TouchableOpacity>
                ))}
              </>
            ) : misVehiculos.length === 1 ? (
              <>
                <Text style={s.mantLbl}>Vehículo</Text>
                <View style={[s.sosVeh, s.sosVehOn]}>
                  <Text style={[s.sosVehT, { fontWeight: '800' }]}>{misVehiculos[0].model}</Text>
                  <Text style={s.sosVehS}>{misVehiculos[0].plate}</Text>
                </View>
              </>
            ) : (
              <Text style={[s.muted, { marginTop: 10 }]}>No tienes vehículos registrados en este taller.</Text>
            )}

            <Text style={s.mantLbl}>¿Qué le pasó al vehículo? *</Text>
            <TextInput style={[s.mantInput, { height: 90, textAlignVertical: 'top' }]} value={sosDesc} onChangeText={setSosDesc}
              placeholder="Ej. Se apagó en la vía y no arranca" placeholderTextColor="#9aa3ad" multiline />

            <Text style={s.mantLbl}>¿Dónde estás? *</Text>
            <TextInput style={s.mantInput} value={sosUbi} onChangeText={setSosUbi}
              placeholder="Ej. Autopista Regional, km 12, sentido este" placeholderTextColor="#9aa3ad" />

            <TouchableOpacity style={s.sosGPSBtn} onPress={tomarUbicacion} disabled={sosGPS}>
              <Text style={s.sosGPSBtnT}>{sosGPS ? 'Obteniendo ubicación…' : (sosCoords ? '📍 Ubicación adjunta ✓ (tocar para actualizar)' : '📍 Adjuntar mi ubicación actual')}</Text>
            </TouchableOpacity>
            {sosCoords ? <Text style={s.sosCoords}>Lat {sosCoords.lat.toFixed(5)} · Lng {sosCoords.lng.toFixed(5)}</Text> : null}

            <TouchableOpacity style={[s.sosEnviar, sosEnviando && { opacity: 0.6 }]} onPress={enviarSOS} disabled={sosEnviando}>
              <Text style={s.sosEnviarT}>{sosEnviando ? 'Enviando…' : '🚨 Enviar solicitud de auxilio'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSosOpen(false)}>
              <Text style={s.mantSkip}>Cancelar</Text>
            </TouchableOpacity>
            <View style={{ height: 10 }} />
          </ScrollView>
        </View></View>
      </ModalKB>

      <VisorFoto uri={fotoAmpliada} onClose={() => setFotoAmpliada(null)} />

      {/* El video se abre en el navegador del celular (evita depender de un reproductor dentro de la app) */}

      <ModalKB visible={notifOpen} transparent animationType="slide" onRequestClose={() => setNotifOpen(false)}>
        <View style={s.modalWrap}><View style={s.modalCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={s.cardH}>Avisos del taller</Text>
            <TouchableOpacity onPress={() => setNotifOpen(false)}><Text style={{ fontSize: 20, color: '#6b7480' }}>✕</Text></TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 380 }}>
            {misNotifs.length ? [...misNotifs].reverse().map((n, i) => (
              <View key={i} style={[s.notifRow, !n.read && { backgroundColor: '#fffaf0' }]}>
                <Text style={{ fontSize: 18, marginRight: 10 }}>{n.atencion ? '⚠️' : n.listo ? '✅' : '🔔'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.notifT}>{n.text}</Text>
                  <Text style={s.notifM}>{n.veh}{n.time ? ' · ' + n.time : ''}</Text>
                </View>
              </View>
            )) : <Text style={s.muted}>No tienes avisos.</Text>}
          </ScrollView>
          {sinLeer ? <TouchableOpacity style={s.btn} onPress={() => { marcarLeidas(); setNotifOpen(false); }}><Text style={s.btnT}>Marcar como leídos</Text></TouchableOpacity> : null}
        </View></View>
      </ModalKB>
    </View>
  );
}

/* ============ TARJETA DE TRABAJO DEL TÉCNICO (se despliega debajo) ============ */
// Convierte d/m/aaaa o aaaa-mm-dd a número AAAAMMDD
const aNumF = (f) => {
  if (!f) return 0;
  const t = String(f).trim(); let d, m, a;
  if (t.includes('/')) { const p = t.split('/'); d = +p[0]; m = +p[1]; a = +p[2]; }
  else if (t.includes('-')) { const p = t.split('-'); if (p[0].length === 4) { a = +p[0]; m = +p[1]; d = +p[2]; } else { d = +p[0]; m = +p[1]; a = +p[2]; } }
  else return 0;
  if (!a || !m || !d) return 0;
  if (a < 100) a += 2000;
  return a * 10000 + m * 100 + d;
};
const hoyNum = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
// Un aviso de mantenimiento sigue activo hasta que llega su fecha
const mantVigente = (n) => n && n.mantenimiento && n.vence && aNumF(n.vence) > hoyNum();

// Fondo muy suave derivado del color de la marca, para que la tarjeta no se vea plana
function tintMarca(nombre) {
  const c = colorMarca(nombre);
  if (c && c.startsWith('hsl')) return c.replace(/(\d+)%\)$/, '96%)').replace(',55%,', ',60%,');
  // hex -> rgba muy tenue
  const h = (c || '#888').replace('#', '');
  if (h.length === 6) { const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16); return `rgba(${r},${g},${b},0.07)`; }
  return '#fff';
}
const fechaCorta = (f) => {
  if (!f) return '—';
  try { const d = new Date(f); if (!isNaN(d)) return d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) {}
  return String(f);
};

export function TrabajoCard({ v, i, tallerId, cliente, abierto, onToggle, data, guardar, me, cur, onTerminado, acciones }) {
  const [mantOpen, setMantOpen] = useState(false);
  const [mantTipo, setMantTipo] = useState('');
  const [mantKm, setMantKm] = useState('');
  const [mantFecha, setMantFecha] = useState('');
  const [calMantOpen, setCalMantOpen] = useState(false);
  const avs = v.advances || [];
  const ultimoAvance = avs.length ? (avs[avs.length - 1].ago || avs[avs.length - 1].t || '') : '';
  const st = STATUS[v.status] || STATUS.espera;
  const [prog, setProg] = useState(v.progress || 0);
  const [txt, setTxt] = useState('');
  const [fotos, setFotos] = useState([]); // [{ uri, txt }] fotos locales, se suben al guardar
  const [notificarAhora, setNotificarAhora] = useState(true); // ¿notificar este avance al cliente?
  const [subiendoFotos, setSubiendoFotos] = useState('');
  const MAX_FOTOS = 10;
  const [video, setVideo] = useState(null); // uri local, antes de subir
  const [videoThumb, setVideoThumb] = useState(null); // uri local de la miniatura
  const [videoDuracionSeg, setVideoDuracionSeg] = useState(0);
  const [subiendoVideo, setSubiendoVideo] = useState(false);
  const [guardandoAvance, setGuardandoAvance] = useState(false);
  const [avanceModalOpen, setAvanceModalOpen] = useState(false);
  const [fotoZoomTC, setFotoZoomTC] = useState(null);
  const [adicional, setAdicional] = useState(false);
  const [histVehOpen, setHistVehOpen] = useState(false);
  const [verTodosAv, setVerTodosAv] = useState(false); // historial del trabajo: solo el último avance, con botón para ver el detalle
  const [reporteOpen, setReporteOpen] = useState(false);
  const [editAv, setEditAv] = useState(null); // { id, t, fotos:[{url,txt}], nuevas:[{uri,txt}] }
  const [guardandoEdit, setGuardandoEdit] = useState(false);
  const [txtAd, setTxtAd] = useState('');
  useEffect(() => { setProg(v.progress || 0); }, [v.progress]);

  const tomarDeCamara = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permiso', 'Se necesita acceso a la cámara.'); return; }
    await new Promise((ok) => setTimeout(ok, 400));
    const r = await ImagePicker.launchCameraAsync({ quality: 0.45 });
    aplicarFoto(r);
  };
  const abriendoFoto = useRef(false);
  const aplicarFoto = (r) => {
    if (r && !r.canceled && r.assets && r.assets.length) {
      const nuevas = r.assets.filter((a) => a && a.uri).map((a) => ({ uri: a.uri, txt: '' }));
      setFotos((prev) => [...prev, ...nuevas].slice(0, MAX_FOTOS));
    }
  };
  // En Android, si el sistema cierra la app mientras se elige la foto, el resultado queda pendiente: lo recuperamos.
  useEffect(() => {
    (async () => {
      try {
        if (ImagePicker.getPendingResultAsync) {
          const pend = await ImagePicker.getPendingResultAsync();
          if (pend && !pend.code) aplicarFoto(Array.isArray(pend) ? { assets: pend } : pend);
        }
      } catch (e) { /* sin pendiente */ }
    })();
  }, []);
  const elegirDeGaleria = async () => {
    if (abriendoFoto.current) return;
    abriendoFoto.current = true;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert('Permiso', 'Se necesita acceso a las fotos.'); return; }
      await new Promise((ok) => setTimeout(ok, 400)); // deja que cierre el aviso antes de abrir la galería
      const cupo = Math.max(1, MAX_FOTOS - fotos.length);
      if (fotos.length >= MAX_FOTOS) { Alert.alert('Máximo de fotos', 'Puedes agregar hasta ' + MAX_FOTOS + ' fotos por avance.'); return; }
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.45, allowsMultipleSelection: true, selectionLimit: cupo });
      aplicarFoto(r);
    } catch (e) {
      Alert.alert('No se pudo cargar la foto', (e && e.message) || 'Intenta de nuevo.');
    } finally {
      abriendoFoto.current = false;
    }
  };
  const pickFoto = () => {
    Alert.alert('Agregar foto', '¿De dónde quieres tomar la foto?', [
      { text: '📷 Cámara', onPress: tomarDeCamara },
      { text: '🖼️ Galería', onPress: elegirDeGaleria },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  const procesarVideo = async (uri, duracionMs) => {
    try {
      const { uri: thumbUri } = await VideoThumbnails.getThumbnailAsync(uri, { time: 500 });
      setVideoThumb(thumbUri);
    } catch (e) { setVideoThumb(null); }
    setVideo(uri);
    setVideoDuracionSeg(Math.round((duracionMs || 0) / 1000));
  };
  // Sistema de planes: Lite no permite video; Pro y Premium tienen un límite de minutos
  // de video acumulados por vehículo (lo amplía el super administrador en Pro, y también
  // el administrador del taller en Premium — se configura en el módulo Configuración).
  const plan = (data.config && data.config.plan) || 'pro';
  const limiteMin = (data.config && data.config.videoMinutosPorVehiculo) || 1;
  const limiteSeg = limiteMin * 60;
  const segUsados = (v.advances || []).reduce((a, x) => a + (x.video ? (x.videoDuracion || 0) : 0), 0);
  const segRestante = Math.max(0, limiteSeg - segUsados);
  const grabarVideoCamara = async () => {
    if (segRestante <= 0) { Alert.alert('Sin tiempo de video disponible', 'Este vehículo ya usó los ' + limiteMin + ' minuto(s) de video que permite la versión ' + plan.toUpperCase() + ' del taller. Pide al administrador que amplíe el límite.'); return; }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permiso', 'Se necesita acceso a la cámara.'); return; }
    const tope = Math.min(15, segRestante);
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: tope, quality: 0.3 });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const asset = r.assets[0];
    // La cámara del celular no siempre respeta el límite que le pedimos — si de todas
    // formas grabó más de lo permitido, lo rechazamos aquí en vez de subirlo igual
    // (eso era lo que dejaba la app "colgada": intentaba subir un video más pesado de
    // lo esperado).
    if (asset.duration && asset.duration > (tope * 1000 + 1500)) {
      Alert.alert('El video quedó más largo de lo permitido', 'Grabaste ' + Math.round(asset.duration / 1000) + ' segundos, pero a este vehículo le quedaban ' + tope + '. Vuelve a grabar y suelta antes de que se cumpla el tiempo.');
      return;
    }
    procesarVideo(asset.uri, asset.duration);
  };
  const elegirVideoGaleria = async () => {
    if (segRestante <= 0) { Alert.alert('Sin tiempo de video disponible', 'Este vehículo ya usó los ' + limiteMin + ' minuto(s) de video que permite la versión ' + plan.toUpperCase() + ' del taller. Pide al administrador que amplíe el límite.'); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permiso', 'Se necesita acceso a la galería.'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 0.5 });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const asset = r.assets[0];
    const MAX_MB = 100;
    if (asset.fileSize && asset.fileSize > MAX_MB * 1024 * 1024) {
      Alert.alert('Video muy pesado', 'Este video pesa ' + (asset.fileSize / (1024 * 1024)).toFixed(1) + ' MB — es demasiado incluso para comprimir en el celular. Elige uno más liviano, o graba uno nuevo directo desde la cámara.');
      return;
    }
    if (asset.duration && asset.duration > segRestante * 1000) {
      Alert.alert('Video muy largo', 'A este vehículo le quedan ' + segRestante + ' segundo(s) de video disponibles (versión ' + plan.toUpperCase() + '). Elige uno más corto.');
      return;
    }
    procesarVideo(asset.uri, asset.duration);
  };
  const pickVideo = () => {
    if (plan === 'lite') { Alert.alert('No disponible en tu versión', 'La versión LITE de este taller no incluye subir video en los avances. Pide al administrador que actualice a la versión PRO o PREMIUM.'); return; }
    const tope = Math.min(15, segRestante);
    Alert.alert('Agregar video', 'Puedes grabar hasta ' + tope + ' segundo(s) — suelta la grabación antes de que se cumpla ese tiempo. ¿De dónde quieres el video?', [
      { text: '🎥 Grabar ahora', onPress: grabarVideoCamara },
      { text: '🖼️ Galería', onPress: elegirVideoGaleria },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  // Actualiza el vehículo y (opcional) agrega un aviso para el cliente
  const miMecanico = (data.mecanicos || []).find((m) => m.n === me.nombre);
  // Técnico normal: bandera del mecánico. Administrador que trabaja como técnico: su propia casilla "notificar al cliente".
  const notificaDirecto = !!((miMecanico && miMecanico.notificarCliente) || me.notificarAutomatico);
  // El administrador siempre puede notificar al cliente; el técnico solo si tiene la casilla "Notificar al cliente".
  const esAdm = !!(me && (me.rol === 'administrador' || me.rol === 'superadmin' || me.esAdmin));
  const puedeNotificar = notificaDirecto || esAdm;
  const nuevoId = () => Date.now() + '-' + Math.random().toString(36).slice(2);
  // opts.notificar === false → el avance queda interno (el cliente NO lo ve hasta que se notifique).
  const aplicar = (cambios, avance, notif, opts = {}) => {
    const visible = puedeNotificar && opts.notificar !== false;
    const vehicles = (data.vehicles || []).map((x) => {
      if (x.id !== v.id) return x;
      const nv = { ...x, ...cambios };
      if (cambios && cambios.progress !== undefined) nv.progressAt = Date.now();
      const lista = Array.isArray(avance) ? avance : (avance ? [avance] : []);
      // Si el mecánico avanza o registra algo, el trabajo vuelve solo a "En reparación" (se quita "Esperando repuesto" / "En espera")
      if (!(cambios && cambios.status) && (!x.status || ['wait', 'espera', 'reprog'].includes(x.status)) && ((cambios && cambios.progress !== undefined) || lista.length)) nv.status = 'rep';
      if (lista.length) nv.advances = [...(x.advances || []), ...lista.map((av) => ({ ...av, id: av.id || nuevoId(), at: av.at || Date.now(), notificadoCliente: notif ? visible : false, pendienteRevision: !!(notif && !puedeNotificar) }))];
      return nv;
    });
    let notifs = data.notifs || [];
    if (notif && visible) notifs = [...notifs, { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), at: Date.now(), owner: v.owner, veh: v.model, text: notif.text, time: 'ahora', read: false, atencion: !!notif.atencion, listo: !!notif.listo }];
    guardar({ ...data, vehicles, notifs });
  };

  // Al soltar la línea de avance se guarda el porcentaje (sin avisar al cliente).
  const confirmarProgreso = (val) => {
    if (val <= (v.progress || 0)) return; // nunca retrocede
    const cambios = { progress: val };
    if (val > 0 && (!v.status || v.status === 'espera' || v.status === 'reprog')) cambios.status = 'rep';
    aplicar(cambios, { t: '📊 Avance del trabajo: ' + val + '%', m: (me && (me.nombre || me.n)) || v.mech || 'Taller', type: 'estado', ago: 'ahora' }, { text: '🔧 Tu ' + v.model + ' va al ' + val + '% de avance' });
  };
  const culminarTrabajo = () => {
    Alert.alert('Trabajo culminado', '¿Marcar este trabajo como terminado?' + (puedeNotificar ? ' Se avisará al cliente que su vehículo está listo.' : ' El administrador lo revisará y avisará al cliente.'), [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sí, culminado', onPress: () => cambiarEstado('term') },
    ]);
  };

  const cambiarEstado = (code) => {
    const st2 = STATUS[code];
    const cambios = { status: code };
    if (code === 'term') cambios.progress = 100;
    if (code === 'rep' && !v.progress) cambios.progress = 10;
    aplicar(cambios,
      { t: st2.l, m: 'Actualizado por ' + (me.nombre || 'el técnico'), type: code === 'term' ? 'term' : 'estado', ago: 'ahora' },
      code === 'term' ? { text: '✅ Tu vehículo está listo para retirar', listo: true } : { text: 'Estado actualizado: ' + st2.l });
    if (code === 'term') { setMantOpen(true); if (onTerminado) onTerminado(); } // pedir el próximo mantenimiento + avisar
  };

  // Guarda el próximo mantenimiento y avisa al cliente
  const guardarMantenimiento = () => {
    if (!mantFecha.trim()) { Alert.alert('Falta la fecha', 'Indica cuándo debe volver el vehículo.'); return; }
    const prox = { tipo: mantTipo || 'Mantenimiento general', km: mantKm || '—', fecha: mantFecha.trim(), creado: new Date().toLocaleDateString('es-VE'), mech: me.nombre || '' };
    const vehicles = (data.vehicles || []).map((x) => (x.id === v.id ? { ...x, proximoMant: prox } : x));
    const notifs = [...(data.notifs || []), {
      id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), at: Date.now(),
      owner: v.owner, veh: v.model,
      text: '🔔 Próximo mantenimiento: ' + prox.tipo + ' · ' + (prox.km !== '—' ? prox.km + ' km · ' : '') + 'para el ' + prox.fecha,
      time: 'ahora', read: false, mantenimiento: true, vence: prox.fecha,
    }];
    guardar({ ...data, vehicles, notifs });
    setMantOpen(false); setMantTipo(''); setMantKm(''); setMantFecha('');
    Alert.alert('Listo', 'Trabajo terminado y próximo mantenimiento programado.\n\nSe notificó al cliente.');
  };

  const guardarAvance = async () => {
    if (guardandoAvance) return; // ya se está guardando — evita que un doble toque cree un avance repetido
    if (!txt.trim() && prog === (v.progress || 0) && !fotos.length && !video) { Alert.alert('Nada que registrar', 'Escribe una descripción, cambia el porcentaje, o adjunta una foto o video.'); return; }
    setGuardandoAvance(true);
    let videoUrl = null, videoThumbUrl = null;
    if (video) {
      setSubiendoVideo(true);
      try {
        videoUrl = await subirMedia(video, 'video', 'video/mp4');
        if (videoThumb) videoThumbUrl = await subirMedia(videoThumb, 'miniatura', 'image/jpeg');
      } catch (e) {
        setSubiendoVideo(false); setGuardandoAvance(false);
        Alert.alert('No se pudo subir el video', e.message || 'Intenta de nuevo. Puedes guardar el avance sin video.');
        return;
      }
      setSubiendoVideo(false);
    }
    // Fotos: se suben a R2 (solo se guarda el enlace, así el estado del taller no engorda).
    // Si R2 no responde, esa foto se guarda en el propio avance como respaldo para no perderla.
    const urls = [];
    for (let i = 0; i < fotos.length; i++) {
      setSubiendoFotos('Subiendo foto ' + (i + 1) + ' de ' + fotos.length + '…');
      let url = null;
      try { url = await subirMedia(fotos[i].uri, 'foto', 'image/jpeg'); } catch (e) { url = null; }
      if (!url) {
        try { const b64 = await FileSystem.readAsStringAsync(fotos[i].uri, { encoding: 'base64' }); url = 'data:image/jpeg;base64,' + b64; } catch (e2) { url = null; }
      }
      if (!url) { setSubiendoFotos(''); setGuardandoAvance(false); Alert.alert('No se pudo cargar la foto ' + (i + 1), 'Revisa tu conexión e intenta de nuevo. No se guardó nada.'); return; }
      urls.push(url);
    }
    setSubiendoFotos('');
    // UN solo avance con todas las fotos elegidas (no una entrada por foto): se notifica como un conjunto.
    const lista = [{
      id: nuevoId(), m: (me.nombre || 'Técnico') + ' · ' + prog + '% completado', type: 'nota', ago: 'ahora',
      t: txt.trim() || 'Avance actualizado',
      ...(urls.length ? { foto: urls[0], fotos: urls } : {}),
      ...(fotos.some((f) => (f.txt || '').trim()) ? { fotosTxt: fotos.map((f) => (f.txt || '').trim()) } : {}),
      ...(urls.length > 1 && txt.trim() ? { aTodas: true } : {}),
      ...(videoUrl ? { video: videoUrl, videoThumb: videoThumbUrl, videoDuracion: videoDuracionSeg } : {}),
    }];
    const cambios = { progress: prog };
    if (prog > 0 && (!v.status || v.status === 'espera' || v.status === 'reprog')) cambios.status = 'rep';
    const visible = puedeNotificar && notificarAhora;
    aplicar(cambios, lista,
      { text: urls.length > 1 ? 'Nuevas fotos del avance en tu vehículo (' + prog + '%)' : 'Nuevo avance en tu vehículo (' + prog + '%)' },
      { notificar: notificarAhora });
    setAvanceModalOpen(false);
    setGuardandoAvance(false);
    setTxt(''); setFotos([]); setVideo(null); setVideoThumb(null); setVideoDuracionSeg(0); setNotificarAhora(true);
    Alert.alert('Listo', visible ? 'Avance registrado y notificado al cliente.' : puedeNotificar ? 'Avance guardado. El cliente aún no lo ve: notifícalo cuando quieras desde "Avances".' : 'Avance registrado. El administrador lo revisará antes de que el cliente lo vea.');
  };

  const abrirEditar = (a, k) => {
    const real = (v.advances || []).length - 1 - k;
    setEditAv({ idx: real, id: a.id, t: a.t || '', fotos: fotosDe(a).map((u, i) => ({ url: u, txt: (a.fotosTxt && a.fotosTxt[i]) || '' })), nuevas: [] });
  };
  // Notificar al cliente (solo administrador): todas las fotos del avance, o una sola foto
  const ejecutarNotificar = (real, fi) => {
    const holder = { t: '🔧 Avance del trabajo' };
    const vehicles = (data.vehicles || []).map((x) => {
      if (x.id !== v.id) return x;
      const orig = (x.advances || [])[real];
      if (!orig) return x;
      const fotos = fotosDe(orig);
      const advances = (x.advances || []).slice();
      if (fi != null && fotos.length > 1) {
        const txts = orig.fotosTxt || [];
        const resto = fotos.filter((_, k) => k !== fi); const restoTxt = txts.filter((_, k) => k !== fi);
        advances[real] = { ...orig, foto: resto[0] || null, fotos: resto, fotosTxt: restoTxt.some(Boolean) ? restoTxt : undefined, editadoAt: Date.now() };
        advances.push({ ...orig, id: nuevoId(), at: Date.now(), foto: fotos[fi], fotos: [fotos[fi]], fotosTxt: txts[fi] ? [txts[fi]] : undefined, pendienteRevision: false, notificadoCliente: true, editadoAt: Date.now() });
        holder.t = '📷 Nueva foto de tu ' + v.model + (txts[fi] ? ': ' + txts[fi] : '');
      } else {
        advances[real] = { ...orig, pendienteRevision: false, notificadoCliente: true, editadoAt: Date.now() };
        holder.t = orig.type === 'atencion' ? '⚠️ Se requiere tu atención: ' + (orig.m || orig.t || '') : (fotos.length ? '📷 ' + (orig.t || 'Avance del trabajo') + ' (' + fotos.length + ' foto' + (fotos.length > 1 ? 's' : '') + ')' : '🔧 ' + (orig.t || 'Avance del trabajo'));
      }
      return { ...x, advances };
    });
    const notifs = [...(data.notifs || []), { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), at: Date.now(), owner: v.owner, veh: v.model, text: holder.t, time: 'ahora', read: false }];
    guardar({ ...data, vehicles, notifs });
    Alert.alert('✅ Notificado', fi != null ? 'El cliente ya puede ver esa foto.' : 'El cliente ya puede ver este avance.');
  };
  const agregarFotosEdit = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert('Permiso', 'Se necesita acceso a las fotos.'); return; }
    await new Promise((ok) => setTimeout(ok, 300));
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.45, allowsMultipleSelection: true, selectionLimit: 10 });
    if (r && !r.canceled && r.assets) setEditAv((e) => (e ? { ...e, nuevas: [...e.nuevas, ...r.assets.filter((x) => x && x.uri).map((x) => ({ uri: x.uri, txt: '' }))] } : e));
  };
  const guardarEdicion = async () => {
    if (!editAv || guardandoEdit) return;
    setGuardandoEdit(true);
    try {
      const urls = editAv.fotos.map((f) => f.url);
      const txts = editAv.fotos.map((f) => (f.txt || '').trim());
      for (let i = 0; i < editAv.nuevas.length; i++) {
        let url = null;
        try { url = await subirMedia(editAv.nuevas[i].uri, 'foto', 'image/jpeg'); } catch (e) { url = null; }
        if (!url) { try { const b64 = await FileSystem.readAsStringAsync(editAv.nuevas[i].uri, { encoding: 'base64' }); url = 'data:image/jpeg;base64,' + b64; } catch (e2) { url = null; } }
        if (!url) { Alert.alert('No se pudo cargar una foto', 'Revisa tu conexión e intenta de nuevo.'); setGuardandoEdit(false); return; }
        urls.push(url); txts.push((editAv.nuevas[i].txt || '').trim());
      }
      const vehicles = (data.vehicles || []).map((x) => {
        if (x.id !== v.id) return x;
        const advances = (x.advances || []).map((av, i) => (i === editAv.idx ? {
          ...av, id: av.id || nuevoId(), t: editAv.t.trim() || av.t, editado: true, editadoAt: Date.now(),
          foto: urls[0] || null, fotos: urls, fotosTxt: txts.some(Boolean) ? txts : undefined,
        } : av));
        return { ...x, advances };
      });
      guardar({ ...data, vehicles });
      setEditAv(null);
    } finally { setGuardandoEdit(false); }
  };

  const enGestion = v.status === 'rep' || v.status === 'wait';
  const reportarAdicional = () => {
    if (!txtAd.trim()) { Alert.alert('Falta', 'Describe el trabajo adicional.'); return; }
    aplicar({ status: 'wait' },
      { t: '⚠️ Requiere autorización del cliente', m: txtAd.trim(), type: 'atencion', ago: 'ahora' },
      { text: '⚠️ Se requiere tu atención: ' + txtAd.trim(), atencion: true });
    setTxtAd(''); setAdicional(false);
    Alert.alert('Enviado', puedeNotificar ? 'Se notificó al cliente que se requiere su atención.' : 'Se envió al administrador para que solicite la autorización al cliente.');
  };

  return (
    <View style={s.jobWrap}>
      {/* Fila de la lista */}
      <TouchableOpacity style={[s.jobRow, { borderLeftWidth: 6, borderLeftColor: colorMarca(marcaDe(v)), backgroundColor: tintMarca(marcaDe(v)) }]} onPress={onToggle} activeOpacity={0.75}>
        <View style={[s.avatar, { backgroundColor: colorMarca(marcaDe(v)) }]}>
          <Text style={s.avatarT}>{v.ini || inits(v.model)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.jobTitle}>{v.model}</Text>
          <View style={s.plate}><Text style={s.plateT}>{v.plate}</Text></View>
          <Text style={s.jobSub}>{v.motivo || 'Sin trabajo definido'}</Text>
          <Text style={s.jobFecha}>📅 Ingresó {fechaCorta(v.ingreso)}{ultimoAvance ? '  ·  🔧 Último avance: ' + ultimoAvance : ''}</Text>
          <View style={s.progBar}><View style={[s.progFill, { width: (v.progress || 0) + '%', backgroundColor: st.c }]} /></View>
          <Text style={{ marginTop: 8, fontSize: 12, fontWeight: '700', color: st.c }}>{abierto ? '▴ Toca para ocultar' : '▾ Toca para ver más detalles'}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 8 }}>
          <View style={[s.pill, { backgroundColor: st.bg }]}><Text style={[s.pillT, { color: st.c }]}>● {st.l}</Text></View>
          <Text style={{ fontSize: 12, fontWeight: '800', color: st.c }}>{v.progress || 0}%</Text>
          <Text style={{ color: '#9aa3ad', fontSize: 16 }}>{abierto ? '▴' : '▾'}</Text>
        </View>
      </TouchableOpacity>

      {/* Detalle desplegado DEBAJO */}
      {abierto && (
        <View style={s.jobDetail}>
          {v.status === 'wait' && !acciones ? (
            <View style={{ backgroundColor: '#FFF6E5', borderWidth: 1.5, borderColor: '#F3C76B', borderRadius: 14, padding: 12, marginBottom: 10 }}>
              <Text style={{ fontWeight: '800', color: '#8a5a00', fontSize: 13.5 }}>⏳ Esperando repuesto</Text>
              <TouchableOpacity style={[s.addAv, { marginTop: 8, backgroundColor: '#16A34A' }]} onPress={() => cambiarEstado('rep')}><Text style={[s.addAvT, { color: '#fff' }]}>▶ Continuar trabajo</Text></TouchableOpacity>
            </View>
          ) : null}
          {(!v.status || v.status === 'espera' || v.status === 'reprog') ? (
            <View style={s.ctrlBox2}>
              <Text style={s.ctrlH}>Este trabajo aún no se ha iniciado</Text>
              <TouchableOpacity style={[s.addAv, { marginTop: 10, backgroundColor: '#2563EB' }]} onPress={() => cambiarEstado('rep')}><Text style={[s.addAvT, { color: '#fff' }]}>▶ Iniciar trabajo</Text></TouchableOpacity>
            </View>
          ) : enGestion ? (
            <View style={s.ctrlBox2}>
              <Text style={s.ctrlH}>Avance del trabajo: {prog}%</Text>
              <ProgressSlider value={prog} onChange={setProg} onComplete={confirmarProgreso} quick={false} min={v.progress || 0} />
              {!adicional ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#FFF6E5', borderColor: '#F3C76B' }]} onPress={() => setAdicional(true)} activeOpacity={0.8}>
                    <Text style={s.ctrlIc}>⚠️</Text><Text style={[s.ctrlT, { color: '#8a5a00' }]}>Reportar adicional</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#16191d', borderColor: '#16191d' }]} onPress={() => setAvanceModalOpen(true)} activeOpacity={0.8}>
                    <Text style={s.ctrlIc}>📷</Text><Text style={[s.ctrlT, { color: '#fff' }]}>Añadir avance</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#16A34A', borderColor: '#16A34A' }]} onPress={culminarTrabajo} activeOpacity={0.8}>
                    <Text style={s.ctrlIc}>✅</Text><Text style={[s.ctrlT, { color: '#fff' }]}>Culminar trabajo</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              {!adicional && !acciones ? (
                <View style={{ marginTop: 8 }}>
                  {v.status === 'wait' ? (
                    <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#16A34A', borderColor: '#16A34A', flex: 0 }]} onPress={() => cambiarEstado('rep')} activeOpacity={0.8}>
                      <Text style={s.ctrlIc}>▶️</Text><Text style={[s.ctrlT, { color: '#fff' }]}>Continuar trabajo</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={[s.ctrlBtn, s.ctrlBtnLight, { flex: 0 }]} onPress={() => cambiarEstado('wait')} activeOpacity={0.8}>
                      <Text style={s.ctrlIc}>🔩</Text><Text style={[s.ctrlT, { color: '#374151' }]}>Esperar repuesto</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : null}
              {adicional ? (
                <View style={{ marginTop: 12 }}>
                  <Text style={s.cardH}>Trabajo adicional (requiere autorización)</Text>
                  <TextInput style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} value={txtAd} onChangeText={setTxtAd} multiline
                    placeholder="Ej. Los discos están desgastados, se requiere rectificado" />
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                    <TouchableOpacity style={[s.addAv, { backgroundColor: '#D97706' }]} onPress={reportarAdicional}><Text style={[s.addAvT, { color: '#fff' }]}>{puedeNotificar ? 'Notificar al cliente' : 'Enviar al administrador'}</Text></TouchableOpacity>
                    <TouchableOpacity style={s.camBtn} onPress={() => setAdicional(false)}><Text style={{ fontWeight: '700' }}>✕</Text></TouchableOpacity>
                  </View>
                </View>
              ) : null}
              {acciones ? (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  {v.status === 'wait' ? (
                    <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#16A34A', borderColor: '#16A34A' }]} onPress={() => cambiarEstado('rep')} activeOpacity={0.8}>
                      <Text style={s.ctrlIc}>▶️</Text><Text style={[s.ctrlT, { color: '#fff' }]}>Continuar trabajo</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={[s.ctrlBtn, s.ctrlBtnLight]} onPress={acciones.onEspera} activeOpacity={0.8}>
                      <Text style={s.ctrlIc}>🔩</Text><Text style={[s.ctrlT, { color: '#374151' }]}>Esp. repuesto</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={[s.ctrlBtn, s.ctrlBtnLight]} onPress={acciones.onTecnico} activeOpacity={0.8}>
                    <Text style={s.ctrlIc}>🔧</Text><Text style={[s.ctrlT, { color: '#374151' }]}>Asignar técnico</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.ctrlBtn, { backgroundColor: '#F5B700', borderColor: '#F5B700' }]} onPress={acciones.onCobrar} activeOpacity={0.8}>
                    <Text style={s.ctrlIc}>💰</Text><Text style={[s.ctrlT, { color: '#16191d' }]}>Cobrar y entregar</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={{ backgroundColor: '#e8f6ec', borderRadius: 12, padding: 11, alignItems: 'center', marginBottom: 8 }}><Text style={{ color: '#0F6E56', fontWeight: '800', fontSize: 14 }}>✅ Trabajo culminado</Text></View>
          )}

          <View style={s.cliBox}>
            <Text style={s.cliTitle}>{v.model} · {v.plate}</Text>
            <Text style={s.cliSub}>{v.motivo || 'Sin trabajo definido'}{v.color ? ' · ' + v.color : ''}</Text>
          </View>





          {(v.advances || []).length ? (
            <>
              <Text style={[s.cardH, { marginTop: 18 }]}>{verTodosAv ? 'Historial del trabajo' : 'Último avance'}</Text>
              {[...(v.advances || [])].reverse().slice(0, verTodosAv ? 1000 : 1).map((a, k) => {
                const real = (v.advances || []).length - 1 - k;
                const pend = !['recep', 'term', 'estado'].includes(a.type) && a.notificadoCliente !== true;
                const fts = fotosDe(a);
                return (
                <View key={a.id || k} style={s.histRow}>
                  <View style={[s.histIcon, { backgroundColor: a.type === 'nota' ? '#e9f0fe' : a.type === 'atencion' ? '#fdecec' : a.type === 'term' ? '#e8f6ec' : '#fdf1e1' }]}>
                    <Text style={{ fontSize: 13 }}>{a.type === 'nota' ? '📝' : a.type === 'atencion' ? '⚠️' : a.type === 'term' ? '✅' : '🔧'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.avT}>{a.t}</Text>
                        <Text style={s.avM}>{a.m}{a.at ? ' · 🕒 ' + fmtFH(a.at) : (a.ago ? ' · ' + a.ago : '')}</Text>
                      </View>
                      {puedeNotificar && pend && (fts.length || a.type === 'nota' || a.type === 'atencion') ? (
                        <TouchableOpacity onPress={() => ejecutarNotificar(real, null)} style={{ backgroundColor: '#fdf3e0', borderWidth: 1, borderColor: '#F5B700', borderRadius: 10, paddingVertical: 6, paddingHorizontal: 9 }} activeOpacity={0.8}>
                          <Text style={{ color: '#b45309', fontWeight: '800', fontSize: 11.5 }}>🔔 {fts.length > 1 ? 'Notificar todas (' + fts.length + ')' : 'Notificar'}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    {fts.length > 1 ? <Text style={{ fontSize: 11.5, color: '#2563EB', fontWeight: '700', marginTop: 4 }}>📷 {fts.length} fotos · {a.t ? 'el comentario aplica a todas' : 'sin comentario general'}</Text> : null}
                    {fts.map((u, fi) => (
                      <View key={fi}>
                        <TouchableOpacity activeOpacity={0.85} onPress={() => setFotoZoomTC(u)}><Image source={{ uri: u }} style={s.histFoto} /></TouchableOpacity>
                        {a.fotosTxt && a.fotosTxt[fi] ? <Text style={{ fontSize: 12, color: '#3a4048', marginTop: 2 }}>💬 {a.fotosTxt[fi]}</Text> : null}
                        {puedeNotificar && pend && fts.length > 1 ? (
                          <TouchableOpacity onPress={() => ejecutarNotificar(real, fi)} style={{ marginTop: 3, alignSelf: 'flex-start', backgroundColor: '#fdf3e0', borderRadius: 8, paddingVertical: 4, paddingHorizontal: 9 }}><Text style={{ color: '#b45309', fontWeight: '700', fontSize: 11.5 }}>🔔 Notificar solo esta foto</Text></TouchableOpacity>
                        ) : null}
                      </View>
                    ))}
                    {(a.type === 'nota' || fts.length) && !['recep', 'term', 'estado', 'atencion'].includes(a.type) ? (
                      <TouchableOpacity onPress={() => abrirEditar(a, k)} style={{ marginTop: 6, alignSelf: 'flex-start', backgroundColor: '#f1f3f5', borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10 }}><Text style={{ fontWeight: '700', fontSize: 12 }}>✏️ Editar</Text></TouchableOpacity>
                    ) : null}
                    {a.notificadoCliente === true ? <Text style={{ fontSize: 11, color: '#0F6E56', fontWeight: '700', marginTop: 3 }}>✅ Notificado al cliente</Text> : a.pendienteRevision ? <Text style={{ fontSize: 11, color: '#b45309', fontWeight: '700', marginTop: 3 }}>{puedeNotificar ? '⏳ Pendiente: toca Notificar para que el cliente lo vea' : '⏳ Esperando revisión del administrador'}</Text> : null}
                  </View>
                </View>
                );
              })}
              {(v.advances || []).length > 1 ? (
                <TouchableOpacity onPress={() => setVerTodosAv(!verTodosAv)} activeOpacity={0.85} style={{ marginTop: 10, alignSelf: 'stretch', backgroundColor: '#f1f4f8', borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '800', color: '#1D4ED8', fontSize: 13.5 }}>{verTodosAv ? '▴ Ocultar el detalle' : '📋 Ver detalle de los avances (' + (v.advances || []).length + ')'}</Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}

          {v.recepcion && v.recepcion.obs ? (
            <View style={s.obsBox}>
              <Text style={s.obsBoxT}>Observación en el acta:</Text>
              <Text style={s.obsBoxM}>{v.recepcion.obs}</Text>
            </View>
          ) : null}



          {v.proximoMant ? (
            <View style={s.mantAviso}>
              <Text style={s.mantAvisoT}>🔔 Próximo mantenimiento</Text>
              <Text style={s.mantAvisoS}>{v.proximoMant.tipo} · {v.proximoMant.km !== '—' ? v.proximoMant.km + ' km · ' : ''}para el {v.proximoMant.fecha}</Text>
            </View>
          ) : null}
        </View>
      )}

      <ModalKB visible={avanceModalOpen} transparent animationType="slide" onRequestClose={() => setAvanceModalOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '88%' }}>
            <ScrollView>
              <Text style={{ fontSize: 17, fontWeight: '800', marginBottom: 4 }}>Registrar avance</Text>
              <Text style={{ fontSize: 12, color: '#6b7480', marginBottom: 12 }}>Escribe qué hiciste, y si quieres agrega una foto o video. Al final presiona Guardar.</Text>
              <TextInput style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} value={txt} onChangeText={setTxt} placeholder="Describe el avance…" multiline />

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <TouchableOpacity style={[s.camBtn, { flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center' }]} onPress={pickFoto}><Text style={{ fontSize: 18 }}>{fotos.length ? '✅' : '📷'}</Text><Text style={{ fontWeight: '700' }}>{fotos.length ? fotos.length + (fotos.length === 1 ? ' foto' : ' fotos') + ' · agregar' : 'Agregar fotos'}</Text></TouchableOpacity>
                {plan !== 'lite' ? <TouchableOpacity style={[s.camBtn, { flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center' }]} onPress={pickVideo}><Text style={{ fontSize: 18 }}>{video ? '✅' : '🎥'}</Text><Text style={{ fontWeight: '700' }}>{video ? 'Video agregado' : 'Agregar video'}</Text></TouchableOpacity> : null}
              </View>

              {fotos.length ? (
                <View style={{ marginTop: 10 }}>
                  {fotos.map((f, i) => (
                    <View key={f.uri + i} style={{ marginBottom: 10 }}>
                      <View>
                        <Image source={{ uri: f.uri }} style={s.prev} />
                        <TouchableOpacity onPress={() => setFotos((prev) => prev.filter((_, k) => k !== i))} style={{ position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>✕</Text>
                        </TouchableOpacity>
                        {fotos.length > 1 ? <View style={{ position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 11.5 }}>{i + 1} / {fotos.length}</Text></View> : null}
                      </View>
                      <TouchableOpacity onPress={() => setFotos((prev) => prev.map((x, k) => (k === i ? { ...x, abierto: !x.abierto } : x)))} style={{ marginTop: 6 }}>
                        <Text style={{ color: '#2563EB', fontWeight: '700', fontSize: 12.5 }}>💬 {f.txt ? 'Comentario de esta foto ✓ (toca para editar)' : 'Escribir un comentario para esta foto'}</Text>
                      </TouchableOpacity>
                      {f.abierto ? (
                        <TextInput style={[s.input, { marginTop: 6, minHeight: 120, textAlignVertical: 'top', fontSize: 15 }]} value={f.txt} multiline autoFocus placeholder={'Comentario de la foto ' + (i + 1)}
                          onChangeText={(t) => setFotos((prev) => prev.map((x, k) => (k === i ? { ...x, txt: t } : x)))} />
                      ) : null}
                    </View>
                  ))}
                  {fotos.length > 1 ? <Text style={{ color: '#6b7480', fontSize: 11.5, marginBottom: 6 }}>La descripción de arriba aplica a todas las fotos. Si quieres, también puedes escribir un comentario distinto en cada foto.</Text> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: '#16A34A', fontWeight: '700', fontSize: 12.5, flex: 1 }}>✓ {fotos.length === 1 ? 'Foto cargada' : fotos.length + ' fotos cargadas'} — se guardan juntas en un solo avance</Text>
                    <TouchableOpacity onPress={() => setFotos([])}><Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12.5 }}>Quitar {fotos.length > 1 ? 'todas' : ''}</Text></TouchableOpacity>
                  </View>
                </View>
              ) : null}
              {video ? (
                <View style={{ marginTop: 10 }}>
                  <View>
                    <Image source={{ uri: videoThumb || video }} style={s.prev} />
                    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,.55)', alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 18, color: '#fff' }}>▶</Text>
                      </View>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <Text style={{ color: '#16A34A', fontWeight: '700', fontSize: 12.5, flex: 1 }}>✓ Video cargado ({videoDuracionSeg}s) — se subirá al guardar</Text>
                    <TouchableOpacity onPress={() => { setVideo(null); setVideoThumb(null); setVideoDuracionSeg(0); }}><Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12.5 }}>Quitar</Text></TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {puedeNotificar ? (
                <TouchableOpacity onPress={() => setNotificarAhora(!notificarAhora)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, backgroundColor: '#f7f8fa', borderRadius: 12, padding: 12 }}>
                  <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: notificarAhora ? '#16A34A' : '#c7ccd2', backgroundColor: notificarAhora ? '#16A34A' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{notificarAhora ? <Text style={{ fontWeight: '900', color: '#fff' }}>✓</Text> : null}</View>
                  <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 13.5 }}>🔔 Notificar este avance al cliente</Text><Text style={{ color: '#6b7480', fontSize: 11.5, marginTop: 2 }}>{notificarAhora ? (fotos.length > 1 ? 'Se enviarán las ' + fotos.length + ' fotos juntas.' : 'El cliente verá el título y podrá abrir el registro.') : 'Quedará solo en el taller; lo puedes notificar después.'}</Text></View>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={[s.addAv, { marginTop: 16 }]} onPress={guardarAvance} disabled={guardandoAvance}><Text style={s.addAvT}>{subiendoVideo ? 'Subiendo video…' : subiendoFotos ? subiendoFotos : guardandoAvance ? 'Guardando…' : 'Guardar'}</Text></TouchableOpacity>
              <TouchableOpacity style={{ marginTop: 10, alignItems: 'center', padding: 6 }} onPress={() => setAvanceModalOpen(false)}><Text style={{ color: '#6b7480', fontWeight: '600' }}>Cancelar</Text></TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </ModalKB>

      <HistorialVehiculo visible={histVehOpen} onClose={() => setHistVehOpen(false)} placa={v.plate} history={data.history || []} vehicles={data.vehicles || []} tallerId={tallerId} cur={cur} />

      <VisorFoto uri={fotoZoomTC} onClose={() => setFotoZoomTC(null)} />
      <ModalKB visible={!!editAv} transparent animationType="slide" onRequestClose={() => setEditAv(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '90%' }}>
            <ScrollView>
              <Text style={{ fontSize: 17, fontWeight: '800', marginBottom: 10 }}>✏️ Editar avance</Text>
              {editAv ? (<>
                <Text style={{ fontWeight: '700', fontSize: 12.5, marginBottom: 4 }}>Comentario (aplica a todas las fotos)</Text>
                <TextInput style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} value={editAv.t} onChangeText={(t) => setEditAv({ ...editAv, t })} multiline />
                {editAv.fotos.map((f, i) => (
                  <View key={'f' + i} style={{ marginTop: 12 }}>
                    <Image source={{ uri: f.url }} style={s.prev} />
                    <TouchableOpacity onPress={() => setEditAv({ ...editAv, fotos: editAv.fotos.filter((_, k) => k !== i) })} style={{ position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>✕</Text></TouchableOpacity>
                    <TextInput style={[s.input, { marginTop: 6, minHeight: 100, textAlignVertical: 'top' }]} multiline value={f.txt} placeholder={'💬 Comentario de la foto ' + (i + 1)} onChangeText={(t) => setEditAv({ ...editAv, fotos: editAv.fotos.map((x, k) => (k === i ? { ...x, txt: t } : x)) })} />
                  </View>
                ))}
                {editAv.nuevas.map((f, i) => (
                  <View key={'n' + i} style={{ marginTop: 12 }}>
                    <Image source={{ uri: f.uri }} style={s.prev} />
                    <TouchableOpacity onPress={() => setEditAv({ ...editAv, nuevas: editAv.nuevas.filter((_, k) => k !== i) })} style={{ position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,.6)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>✕</Text></TouchableOpacity>
                    <TextInput style={[s.input, { marginTop: 6, minHeight: 100, textAlignVertical: 'top' }]} multiline value={f.txt} placeholder="💬 Comentario de esta foto nueva" onChangeText={(t) => setEditAv({ ...editAv, nuevas: editAv.nuevas.map((x, k) => (k === i ? { ...x, txt: t } : x)) })} />
                  </View>
                ))}
                <TouchableOpacity style={{ marginTop: 14, backgroundColor: '#EAF1FF', borderWidth: 1.5, borderColor: '#2563EB', borderRadius: 12, paddingVertical: 13, alignItems: 'center' }} onPress={agregarFotosEdit} activeOpacity={0.8}><Text style={{ fontWeight: '800', fontSize: 15, color: '#1D4ED8' }}>📷  Agregar foto</Text></TouchableOpacity>
                <TouchableOpacity style={{ marginTop: 10, backgroundColor: '#16A34A', borderRadius: 12, paddingVertical: 14, alignItems: 'center', opacity: guardandoEdit ? 0.6 : 1 }} onPress={guardarEdicion} disabled={guardandoEdit} activeOpacity={0.8}><Text style={{ fontWeight: '800', fontSize: 15, color: '#fff' }}>{guardandoEdit ? 'Guardando…' : '✔  Guardar cambios'}</Text></TouchableOpacity>
              </>) : null}
              <TouchableOpacity style={{ marginTop: 10, marginBottom: 6, backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#dc2626', borderRadius: 12, paddingVertical: 13, alignItems: 'center' }} onPress={() => setEditAv(null)} activeOpacity={0.8}><Text style={{ color: '#dc2626', fontWeight: '800', fontSize: 15 }}>✕  Cancelar</Text></TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </ModalKB>

      <ModalKB visible={reporteOpen} transparent animationType="slide" onRequestClose={() => setReporteOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 28 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={{ fontSize: 17, fontWeight: '800' }}>📑 Reporte · {v.model} {v.plate}</Text>
              <TouchableOpacity onPress={() => setReporteOpen(false)}><Text style={{ fontSize: 22, color: '#6b7480' }}>✕</Text></TouchableOpacity>
            </View>
            <TouchableOpacity style={[s.actaBtn, { backgroundColor: '#5B3FC4', marginTop: 10 }]} onPress={() => { setReporteOpen(false); setTimeout(() => setHistVehOpen(true), 250); }}>
              <Text style={s.actaBtnT}>🚗 Historial de vehículo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.actaBtn, { backgroundColor: '#16191d', marginTop: 8 }]} onPress={() => abrirEnNavegador(tallerId, v, 'trabajo')}>
              <Text style={s.actaBtnT}>🌐 Avances realizados</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.actaBtn, { backgroundColor: '#16A34A', marginTop: 8 }]} onPress={() => compartirActaPDF(tallerId, v, 'trabajo')}>
              <Text style={s.actaBtnT}>📄 Compartir acta (PDF con fotos)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ModalKB>

      {/* Formulario de próximo mantenimiento (al terminar el trabajo) */}
      <ModalKB visible={mantOpen} transparent animationType="slide" onRequestClose={() => setMantOpen(false)}>
        <View style={s.mantWrap}><View style={s.mantCard}>
          <Text style={s.mantTit}>Próximo mantenimiento</Text>
          <Text style={s.mantSub}>El trabajo quedó terminado. Programa cuándo debe volver {v.model} ({v.plate}).</Text>

          <Text style={s.mantLbl}>Tipo de mantenimiento</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
            {['Cambio de aceite', 'Frenos', 'Afinamiento', 'Revisión general', 'Alineación'].map((t) => (
              <TouchableOpacity key={t} style={[s.mantChip, mantTipo === t && s.mantChipOn]} onPress={() => setMantTipo(t)}>
                <Text style={[s.mantChipT, mantTipo === t && { color: '#16191d', fontWeight: '800' }]}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput style={s.mantInput} value={mantTipo} onChangeText={setMantTipo} placeholder="O escribe otro tipo…" placeholderTextColor="#9aa3ad" />

          <Text style={s.mantLbl}>Kilometraje para el próximo</Text>
          <TextInput style={s.mantInput} value={mantKm} onChangeText={setMantKm} placeholder="Ej. 90000" placeholderTextColor="#9aa3ad" keyboardType="numeric" />

          <Text style={s.mantLbl}>Fecha sugerida *</Text>
          <TouchableOpacity style={s.mantInput} onPress={() => setCalMantOpen(true)}>
            <Text style={{ color: mantFecha ? '#16191d' : '#9aa3ad', fontSize: 14 }}>{mantFecha || 'Toca para elegir la fecha en el calendario'}</Text>
          </TouchableOpacity>
          <Calendario visible={calMantOpen} valor={mantFecha} titulo="Próximo mantenimiento" onSelect={setMantFecha} onClose={() => setCalMantOpen(false)} />

          <TouchableOpacity style={s.mantBtn} onPress={guardarMantenimiento}>
            <Text style={s.mantBtnT}>Guardar y avisar al cliente</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMantOpen(false)}>
            <Text style={s.mantSkip}>Omitir por ahora</Text>
          </TouchableOpacity>
        </View></View>
      </ModalKB>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#eef0f3' },
  toastWrap: { position: 'absolute', top: 50, right: 14, zIndex: 999, elevation: 20 },
  toastBox: { backgroundColor: '#16A34A', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  toastT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  top: { paddingTop: 52, paddingHorizontal: 18, paddingBottom: 14, backgroundColor: '#eef0f3', flexDirection: 'row', alignItems: 'flex-start' },
  kicker: { color: '#9aa3ad', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  hola: { color: '#F5B700', fontSize: 15, fontWeight: '800', marginTop: 3 },
  h1: { color: '#16191d', fontSize: 27, fontWeight: '800', marginTop: 2 },
  sub: { color: '#6b7480', fontSize: 12, marginTop: 3 },
  hbtn: { minWidth: 44, height: 44, borderRadius: 12, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  hbtnT: { color: '#16191d', fontSize: 13, fontWeight: '800' },
  badge: { position: 'absolute', top: -3, right: -3, backgroundColor: '#dc2626', borderRadius: 9, minWidth: 18, height: 18, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  badgeT: { color: '#fff', fontSize: 10, fontWeight: '800' },
  logout: { backgroundColor: '#fff', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12 },

  jobWrap: { marginBottom: 14 },
  ctrlBox2: { backgroundColor: '#f7f8fa', borderRadius: 14, padding: 12, marginBottom: 12 },
  ctrlBtnLight: { backgroundColor: '#fff', borderColor: '#d5d9de' },
  reporteMini: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#c7ccd2', borderRadius: 10, paddingVertical: 5, paddingHorizontal: 10 },
  reporteMiniT: { fontWeight: '800', fontSize: 11.5, color: '#16191d' },
  ctrlBox: { marginTop: -6, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, borderLeftWidth: 6, padding: 14, paddingTop: 12 },
  ctrlH: { fontSize: 13.5, fontWeight: '800', color: '#16191d', marginBottom: 2 },
  ctrlBtn: { flex: 1, borderWidth: 1.5, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', minHeight: 62 },
  ctrlIc: { fontSize: 20 },
  ctrlT: { fontSize: 11.5, fontWeight: '800', marginTop: 3, textAlign: 'center' },
  reporteBtn: { marginTop: 10, alignSelf: 'flex-end', backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#c7ccd2', borderRadius: 12, paddingVertical: 9, paddingHorizontal: 18 },
  reporteT: { fontWeight: '800', fontSize: 13, color: '#16191d' },
  jobRow: { backgroundColor: '#fff', borderRadius: 18, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  avatar: { width: 52, height: 52, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  avatarT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  jobTitle: { fontSize: 16, fontWeight: '800', color: '#16191d' },
  plate: { alignSelf: 'flex-start', backgroundColor: '#16191d', borderRadius: 7, paddingVertical: 3, paddingHorizontal: 9, marginTop: 5 },
  plateT: { color: '#fff', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  jobSub: { color: '#6b7480', fontSize: 13, marginTop: 7 },
  jobCli: { color: '#16191d', fontSize: 12, marginTop: 6, fontWeight: '600' },
  jobFecha: { color: '#8b929b', fontSize: 11, marginTop: 3 },
  histLink: { color: '#2563EB', fontWeight: '700', fontSize: 12.5 },
  sosChip: { backgroundColor: '#dc2626', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, marginRight: 8 },
  sosChipT: { color: '#fff', fontWeight: '900', fontSize: 14, letterSpacing: 0.5 },
  sosBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#dc2626', borderRadius: 16, padding: 16, marginTop: 18 },
  sosBtnIco: { fontSize: 26 },
  sosBtnT: { color: '#fff', fontWeight: '800', fontSize: 16 },
  sosBtnS: { color: '#ffd9d9', fontSize: 12, marginTop: 2 },
  sosDatos: { backgroundColor: '#f5f7f9', borderRadius: 12, padding: 12, marginTop: 10 },
  sosDato: { fontSize: 12.5, color: '#16191d', marginBottom: 3 },
  sosDatoL: { color: '#6b7480' },
  sosVeh: { borderWidth: 1, borderColor: '#e2e5ea', borderRadius: 12, padding: 12, marginTop: 8 },
  sosVehOn: { borderColor: '#dc2626', backgroundColor: '#fff5f5' },
  sosVehT: { fontSize: 14, color: '#16191d' },
  sosVehS: { fontSize: 12, color: '#6b7480', marginTop: 2 },
  sosGPSBtn: { backgroundColor: '#16191d', borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 10 },
  sosGPSBtnT: { color: '#fff', fontWeight: '700', fontSize: 13 },
  sosCoords: { fontSize: 11.5, color: '#6b7480', textAlign: 'center', marginTop: 6 },
  sosEnviar: { backgroundColor: '#dc2626', borderRadius: 13, paddingVertical: 16, alignItems: 'center', marginTop: 18 },
  sosEnviarT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  mantWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,.55)', justifyContent: 'flex-end' },
  mantCard: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 30 },
  mantTit: { fontSize: 18, fontWeight: '800', color: '#16191d' },
  mantSub: { fontSize: 12.5, color: '#6b7480', marginTop: 4, marginBottom: 14 },
  mantLbl: { fontSize: 12.5, fontWeight: '700', color: '#16191d', marginTop: 12, marginBottom: 6 },
  mantInput: { borderWidth: 1, borderColor: '#e2e5ea', borderRadius: 11, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, color: '#16191d', backgroundColor: '#fafbfc' },
  mantChip: { borderWidth: 1, borderColor: '#e2e5ea', borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 },
  mantChipOn: { backgroundColor: '#F5B700', borderColor: '#F5B700' },
  mantChipT: { fontSize: 12.5, color: '#6b7480' },
  mantBtn: { backgroundColor: '#16A34A', borderRadius: 13, paddingVertical: 15, alignItems: 'center', marginTop: 20 },
  mantBtnT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  mantSkip: { textAlign: 'center', color: '#6b7480', marginTop: 14, fontSize: 13 },
  mantAviso: { backgroundColor: '#fff8e6', borderWidth: 1, borderColor: '#f3d79a', borderRadius: 12, padding: 12, marginTop: 12 },
  mantAvisoT: { fontWeight: '800', fontSize: 13, color: '#8a6d1f' },
  mantAvisoS: { fontSize: 12.5, color: '#8a6d1f', marginTop: 3 },
  progBar: { height: 8, backgroundColor: '#e7e9ec', borderRadius: 4, marginTop: 9, overflow: 'hidden' },
  progFill: { height: 8, backgroundColor: '#F5B700', borderRadius: 4 },
  pill: { borderRadius: 20, paddingVertical: 5, paddingHorizontal: 11 },
  pillT: { fontSize: 11.5, fontWeight: '700' },

  jobDetail: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginTop: 8, borderTopWidth: 3, borderColor: '#F5B700' },
  cliBox: { backgroundColor: '#f6f8fa', borderRadius: 12, padding: 13, marginBottom: 14 },
  cliTitle: { fontSize: 15, fontWeight: '800', color: '#16191d' },
  cliSub: { fontSize: 12.5, color: '#6b7480', marginTop: 3 },
  telBtn: { flex: 1, backgroundColor: '#16191d', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  telBtnT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  cardH: { fontSize: 14.5, fontWeight: '800', color: '#16191d' },
  estGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  estBtn: { width: '47%', borderWidth: 1, borderColor: '#e7e9ec', borderRadius: 12, paddingVertical: 13, alignItems: 'center', backgroundColor: '#fff' },
  estBtnOn: { backgroundColor: '#16191d', borderColor: '#16191d' },
  estBtnT: { fontWeight: '700', fontSize: 13, color: '#16191d' },
  input: { borderWidth: 1, borderColor: '#e7e9ec', borderRadius: 12, padding: 13, fontSize: 14, marginTop: 8, backgroundColor: '#fff' },
  addAv: { flex: 1, backgroundColor: '#16191d', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  addAvT: { color: '#fff', fontWeight: '800' },
  camBtn: { width: 56, borderWidth: 1, borderColor: '#e7e9ec', borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  prev: { width: '100%', height: 150, borderRadius: 12, marginTop: 10 },
  adBtn: { borderWidth: 1.5, borderColor: '#f3d79a', backgroundColor: '#fffaf0', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
  adBtnT: { color: '#D97706', fontWeight: '800' },
  avRow: { paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f1f3f5' },
  avT: { fontWeight: '700', fontSize: 13, color: '#16191d' },
  avM: { color: '#6b7480', fontSize: 12, marginTop: 2 },
  histRow: { flexDirection: 'row', gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderColor: '#f1f3f5' },
  histIcon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  histFoto: { width: '100%', height: 150, borderRadius: 10, marginTop: 8 },
  obsBox: { backgroundColor: '#eef4ff', borderRadius: 12, padding: 13, marginTop: 14, borderLeftWidth: 3, borderColor: '#2563EB' },
  obsBoxT: { fontWeight: '800', fontSize: 12.5, color: '#2563EB' },
  obsBoxM: { color: '#16191d', fontSize: 13, marginTop: 4 },

  heroCard: { backgroundColor: '#16191d', borderRadius: 20, padding: 20, marginBottom: 14 },
  heroPlate: { color: '#9aa3ad', fontSize: 13, fontWeight: '600' },
  heroModel: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 6 },
  heroLbl: { color: '#9aa3ad', fontSize: 12, marginTop: 14 },
  heroPct: { color: '#fff', fontSize: 30, fontWeight: '800' },
  heroBar: { flex: 1, height: 10, backgroundColor: '#2b3138', borderRadius: 5, overflow: 'hidden' },
  heroFill: { height: 10, backgroundColor: '#F5B700', borderRadius: 5 },
  heroVal: { color: '#fff', fontSize: 15, fontWeight: '800', marginTop: 3 },

  card: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e7e9ec' },
  cardTxt: { color: '#6b7480', fontSize: 13.5, marginTop: 5 },
  timeRow: { flexDirection: 'row', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderColor: '#f1f3f5' },
  timeIcon: { width: 38, height: 38, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  timeT: { fontWeight: '700', fontSize: 14, color: '#16191d' },
  timeM: { color: '#6b7480', fontSize: 12.5, marginTop: 2 },
  timeFoto: { width: '100%', height: 130, borderRadius: 10, marginTop: 8 },
  verFoto: { fontSize: 11, color: '#2563EB', fontWeight: '700', marginTop: 4, textAlign: 'center' },
  autBtn: { flex: 1, backgroundColor: '#16A34A', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  autBtnT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  fotoModalWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,.92)', justifyContent: 'center', alignItems: 'center' },
  fotoModalImg: { width: '95%', height: '80%' },
  fotoModalCerrar: { color: '#fff', marginTop: 16, fontSize: 14 },
  secTitle: { fontSize: 14, fontWeight: '800', color: '#16191d', marginBottom: 10 },
  muted: { color: '#6b7480', fontSize: 13.5, padding: 6 },
  avisoBar: { backgroundColor: '#fffaf0', borderWidth: 1.5, borderColor: '#f3d79a', borderRadius: 12, padding: 13, marginBottom: 14 },
  avisoBarT: { color: '#D97706', fontWeight: '800', fontSize: 13 },
  err: { color: '#dc2626', padding: 18, fontSize: 14 },
  retry: { alignSelf: 'flex-start', marginLeft: 18, backgroundColor: '#F5B700', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 20 },
  actaBtn: { backgroundColor: '#16191d', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
  actaBtnT: { color: '#fff', fontWeight: '800', fontSize: 14 },
  btn: { backgroundColor: '#F5B700', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 14 },
  btnT: { fontWeight: '800', color: '#16191d' },
  notifRow: { flexDirection: 'row', paddingVertical: 12, paddingHorizontal: 10, borderRadius: 10, borderBottomWidth: 1, borderColor: '#f1f3f5', alignItems: 'center' },
  notifT: { fontWeight: '700', fontSize: 13.5, color: '#16191d' },
  notifM: { color: '#6b7480', fontSize: 12, marginTop: 2 },
  modalWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: 34 },
  citaLabel: { fontSize: 13, fontWeight: '800', color: '#16191d', marginTop: 16, marginBottom: 8 },
  citaBtn: { backgroundColor: '#2563EB', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
  citaBtnT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  citaInput: { backgroundColor: '#f7f8fa', borderRadius: 12, padding: 12, minHeight: 70, textAlignVertical: 'top', fontSize: 14, color: '#16191d' },
  horaChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: '#f0f2f5', borderWidth: 1, borderColor: '#e3e7ec' },
  horaChipT: { fontSize: 13, fontWeight: '700', color: '#3a4048' },
  horaSel: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  horaOcupada: { backgroundColor: '#e3e7ec', borderColor: '#d3d8de' },
  cotizaFila: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f0f2f5' },
  cotizaK: { color: '#6b7480', fontSize: 13 },
  cotizaV: { color: '#16191d', fontSize: 13, fontWeight: '700', flex: 1, textAlign: 'right' },
  repuestoFila: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f0f2f5' },
  totalFila: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 12, borderTopWidth: 2, borderColor: '#e3e7ec' },
  pagoCard: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#eef0f2' },
  citaAviso: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#e8f6ec', borderRadius: 16, padding: 16, marginTop: 14, borderWidth: 1, borderColor: '#16a34a' },
});
