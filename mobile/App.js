import './src/theme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View, Text, TouchableOpacity, KeyboardAvoidingView, Modal, Linking, AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadSession, despertarServidor, getApiUrl } from './src/api';
import { useTema } from './src/theme';
import LoginScreen from './src/screens/Login';
import HomeScreen from './src/screens/Home';
import AdminHomeScreen from './src/screens/AdminHome';
import { extraerToken, guardarInvitacionPendiente, notificarInvitacion } from './src/registro';

const Stack = createNativeStackNavigator();

// Red de seguridad: si una pantalla falla al dibujar, muestra un aviso en vez de pantalla negra.
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.log('Error de pantalla:', error, info); }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, backgroundColor: '#f3f4f6', justifyContent: 'center', alignItems: 'center', padding: 30 }}>
          <Text style={{ fontSize: 40, marginBottom: 10 }}>⚠️</Text>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#16191d', textAlign: 'center' }}>Ocurrió un problema al mostrar esta pantalla</Text>
          <Text style={{ fontSize: 13, color: '#6b7480', textAlign: 'center', marginTop: 8 }}>{String(this.state.error && this.state.error.message || this.state.error)}</Text>
          <TouchableOpacity onPress={() => this.setState({ error: null })} style={{ backgroundColor: '#F5B700', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 22, marginTop: 18 }}>
            <Text style={{ fontWeight: '800', color: '#16191d' }}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

// Android 16 obliga a dibujar bajo la barra de navegación: este margen evita que tape botones al final de las pantallas.
function MargenInferior({ children }) {
  const insets = useSafeAreaInsets();
  const oscuro = useTema();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: oscuro ? '#0E1627' : '#f3f4f6' }} behavior="padding">
      <View style={{ flex: 1, paddingBottom: insets.bottom, width: '100%', maxWidth: 820, alignSelf: 'center' }}>{children}</View>
    </KeyboardAvoidingView>
  );
}


// Aviso de actualización (Google Play): al abrir la app avisa si hay versión nueva.
// "Más tarde" da 2 días de prórroga; pasados los 2 días ya no se puede usar la app hasta actualizar.
const PLAY_URL = 'market://details?id=com.talleros.app';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=com.talleros.app';
const DIAS_PRORROGA = 2;
function AvisoActualizacion() {
  const [info, setInfo] = useState(null); // { build, notas, restanteMs, obligatoria }
  const revisar = React.useCallback(async () => {
    try {
      const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
      if (Platform.OS !== 'android' || extra.variant !== 'play') return;
      const mio = Number(extra.versionCode) || 0;
      let playBuild = 0, notas = '';
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 10000);
        const r = await fetch(getApiUrl() + '/api/version', { signal: ctrl.signal }); clearTimeout(t);
        const d = await r.json(); playBuild = Number(d.playBuild) || 0; notas = d.playNotas || '';
        if (playBuild > mio) await AsyncStorage.setItem('upd_target', String(playBuild));
      } catch (e) {
        // sin conexión: usa lo último que se supo
        playBuild = Number(await AsyncStorage.getItem('upd_target')) || 0;
      }
      if (!(playBuild > mio)) { setInfo(null); return; }
      const clave = 'upd_first_' + playBuild;
      let primera = Number(await AsyncStorage.getItem(clave)) || 0;
      if (!primera) { primera = Date.now(); await AsyncStorage.setItem(clave, String(primera)); }
      const restanteMs = primera + DIAS_PRORROGA * 86400000 - Date.now();
      setInfo({ build: playBuild, notas, restanteMs, obligatoria: restanteMs <= 0 });
    } catch (e) {}
  }, []);
  useEffect(() => {
    revisar();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') revisar(); });
    return () => sub && sub.remove();
  }, [revisar]);
  if (!info) return null;
  const dias = Math.max(0, Math.ceil(info.restanteMs / 86400000));
  const abrir = () => Linking.openURL(PLAY_URL).catch(() => Linking.openURL(PLAY_WEB).catch(() => {}));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!info.obligatoria) setInfo(null); }}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.6)', justifyContent: 'center', padding: 28 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 22, alignItems: 'center' }}>
          <Text style={{ fontSize: 42 }}>🚀</Text>
          <Text style={{ fontSize: 19, fontWeight: '800', color: '#16191d', marginTop: 6, textAlign: 'center' }}>Hay una nueva versión de TallerOS</Text>
          {!!info.notas && <Text style={{ color: '#3a4048', marginTop: 8, textAlign: 'center' }}>{info.notas}</Text>}
          <Text style={{ color: info.obligatoria ? '#b91c1c' : '#6b7480', marginTop: 10, textAlign: 'center', fontSize: 13.5, fontWeight: info.obligatoria ? '800' : '400' }}>
            {info.obligatoria
              ? 'Debes actualizar para seguir usando la aplicación.'
              : 'Puedes actualizar ahora o más tarde. Te quedan ' + dias + ' día(s); después será obligatorio.'}
          </Text>
          <TouchableOpacity onPress={abrir} style={{ backgroundColor: '#F5B700', borderRadius: 12, paddingVertical: 14, alignSelf: 'stretch', alignItems: 'center', marginTop: 16 }}>
            <Text style={{ fontWeight: '800', color: '#16191d', fontSize: 15 }}>Actualizar ahora</Text>
          </TouchableOpacity>
          {!info.obligatoria && (
            <TouchableOpacity onPress={() => setInfo(null)} style={{ paddingVertical: 12, marginTop: 6 }}>
              <Text style={{ fontWeight: '700', color: '#6b7480' }}>Más tarde</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

export default function App() {
  useTema(); // vuelve a dibujar toda la app al cambiar ☀️/🌙
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null);
  const [actualizando, setActualizando] = useState(false);

  useEffect(() => {
    loadSession().then((s) => { setSession(s); setReady(true); despertarServidor(); });
  }, []);

  // Enlace de invitación (talleros://unirse/CÓDIGO): lleva al registro de cliente o técnico
  useEffect(() => {
    const alAbrir = async (url) => {
      if (!url || !/unirse\//.test(url)) return;
      const t = extraerToken(url);
      if (!t) return;
      await guardarInvitacionPendiente(t);
      notificarInvitacion(t);
    };
    Linking.getInitialURL().then(alAbrir).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => alAbrir(e && e.url));
    return () => { try { sub.remove(); } catch (e) { /* nada */ } };
  }, []);

  if (actualizando) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#16191d' }}>
        <ActivityIndicator color="#F5B700" size="large" />
        <Text style={{ color: '#fff', marginTop: 14, fontWeight: '700' }}>Actualizando la aplicación…</Text>
        <Text style={{ color: '#9aa3ad', marginTop: 4, fontSize: 12 }}>Un momento, por favor</Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#16191d' }}>
        <ActivityIndicator color="#F5B700" size="large" />
      </View>
    );
  }

  const loggedIn = session && session.token;
  const esAdmin = loggedIn && session.me && (session.me.rol === 'administrador' || session.me.rol === 'superadmin');
  const initial = !loggedIn ? 'Login' : esAdmin ? 'AdminHome' : 'Home';

  return (
    <ErrorBoundary>
    <SafeAreaProvider>
    <MargenInferior>
    <AvisoActualizacion />
    <NavigationContainer>
      <StatusBar style="light" />
      <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={initial}>
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Home" component={HomeScreen} initialParams={{ me: session && session.me, talleres: (session && session.talleres) || [] }} />
        <Stack.Screen name="AdminHome" component={AdminHomeScreen} initialParams={{ me: session && session.me, talleres: (session && session.talleres) || [] }} />
      </Stack.Navigator>
    </NavigationContainer>
    </MargenInferior>
    </SafeAreaProvider>
    </ErrorBoundary>
  );
}
