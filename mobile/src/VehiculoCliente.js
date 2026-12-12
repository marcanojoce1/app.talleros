// El cliente registra SUS vehículos desde la app (mismo formulario que el administrador, sin elegir propietario).
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { Dropdown, etiqueta, ModalKB } from './ui';
import { BotonEscanear } from './ocr';
import { api } from './api';

const TIPO_VEH = ['Automóvil', 'Camioneta / SUV', 'Motocicleta', 'Moto taxi', 'Camión', 'Bus', 'Van'];
const MARCAS_BASE = ['Toyota', 'Chevrolet', 'Ford', 'Hyundai', 'Kia', 'Renault', 'Fiat', 'Jeep', 'Nissan', 'Mitsubishi'];
const quitar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const VACIO = { marca: '', modelo: '', anio: '', plate: '', vin: '', color: '', tipoVeh: 'Automóvil' };

// Pregunta que se hace una sola vez al terminar el registro: ¿deseas registrar tu vehículo?
export function PreguntaVehiculo({ visible, onSi, onNo }) {
  return (
    <ModalKB visible={visible} transparent animationType="fade" onRequestClose={onNo}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.55)', justifyContent: 'center', padding: 22 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 22 }}>
          <Text style={{ fontSize: 40, textAlign: 'center' }}>🚗</Text>
          <Text style={{ fontSize: 19, fontWeight: '900', textAlign: 'center', marginTop: 6, color: '#16191d' }}>¿Deseas registrar tu vehículo?</Text>
          <Text style={{ fontSize: 13.5, color: '#5b6573', textAlign: 'center', marginTop: 8, lineHeight: 20 }}>Así el taller ya lo tiene a tu nombre y podrás pedir citas y seguir tus trabajos. Puedes escanear la tarjeta de propiedad para llenar los datos más rápido.</Text>
          <TouchableOpacity onPress={onSi} style={{ backgroundColor: '#F5B700', borderRadius: 14, padding: 14, marginTop: 18 }}><Text style={{ textAlign: 'center', fontWeight: '900', fontSize: 15, color: '#16191d' }}>Sí, registrar mi vehículo</Text></TouchableOpacity>
          <TouchableOpacity onPress={onNo} style={{ backgroundColor: '#eef1f5', borderRadius: 14, padding: 14, marginTop: 10 }}><Text style={{ textAlign: 'center', fontWeight: '800', fontSize: 14, color: '#3a4048' }}>Ahora no</Text></TouchableOpacity>
          <Text style={{ fontSize: 11.5, color: '#8a94a3', textAlign: 'center', marginTop: 10 }}>Si ahora no, podrás agregarlo cuando quieras desde "Mis vehículos".</Text>
        </View>
      </View>
    </ModalKB>
  );
}

export function ModalMiVehiculo({ visible, onClose, onSaved, marcas }) {
  const [f, setF] = useState(VACIO);
  const [marOpts, setMarOpts] = useState(() => (Array.isArray(marcas) && marcas.length ? marcas : MARCAS_BASE));
  const [guardando, setGuardando] = useState(false);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const cerrar = () => { setF(VACIO); onClose(); };

  const alLeer = (d) => {
    const cambios = {};
    if (d.plate) cambios.plate = d.plate;
    if (d.vin) cambios.vin = d.vin;
    if (d.anio) cambios.anio = d.anio;
    if (d.color) cambios.color = d.color;
    let lista = marOpts;
    if (d.marca) {
      let ex = lista.find((x) => quitar(etiqueta(x)) === quitar(d.marca));
      if (!ex) { ex = { marca: d.marca, modelos: [] }; lista = [...lista, ex]; }
      const nombreMarca = etiqueta(ex);
      cambios.marca = nombreMarca;
      if (d.modelo) {
        cambios.modelo = d.modelo;
        if (!((ex.modelos || []).some((m) => quitar(m) === quitar(d.modelo)))) lista = lista.map((x) => (x === ex ? { marca: nombreMarca, modelos: [...((x && x.modelos) || []), d.modelo] } : x));
      }
    } else if (d.modelo) cambios.modelo = d.modelo;
    if (lista !== marOpts) setMarOpts(lista);
    setF((o) => ({ ...o, ...cambios }));
  };

  const guardar = async () => {
    if (!f.marca) return Alert.alert('Falta un dato obligatorio', 'Indica la marca.');
    if (!f.modelo) return Alert.alert('Falta un dato obligatorio', 'Indica el modelo.');
    if (!f.plate) return Alert.alert('Falta un dato obligatorio', 'Indica la placa.');
    if (!f.anio) return Alert.alert('Falta un dato obligatorio', 'Indica el año.');
    if (!f.color) return Alert.alert('Falta un dato obligatorio', 'Indica el color.');
    setGuardando(true);
    try {
      const r = await api('/api/invitaciones/mi-vehiculo', { method: 'POST', body: JSON.stringify(f), _reintento: false });
      setF(VACIO);
      Alert.alert(r.resultado === 'traspasado' ? '✅ Vehículo traspasado a tu nombre' : '✅ Vehículo registrado con éxito',
        r.resultado === 'traspasado' ? 'Los datos coincidieron con el registro del taller y el vehículo ahora está a tu nombre.' : 'Ya aparece en "Mis vehículos".');
      onSaved && onSaved(r);
    } catch (e) { Alert.alert('No se pudo registrar', (e && e.message) || 'Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setGuardando(false); }
  };

  const lbl = { fontSize: 12.5, fontWeight: '700', color: '#3a4048', marginTop: 12, marginBottom: 4 };
  const inp = { borderWidth: 1, borderColor: '#dfe3e8', borderRadius: 10, padding: 11, fontSize: 15, backgroundColor: '#fff', color: '#16191d' };
  return (
    <ModalKB visible={visible} animationType="slide" onRequestClose={cerrar}>
      <View style={{ flex: 1, backgroundColor: '#f6f7f9' }}>
        <View style={{ paddingTop: 44, paddingBottom: 12, paddingHorizontal: 16, backgroundColor: '#16191d', flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: '#fff', fontWeight: '900', fontSize: 18 }}>🚗 Registrar mi vehículo</Text>
          <TouchableOpacity onPress={cerrar}><Text style={{ color: '#F5B700', fontWeight: '800', fontSize: 15 }}>Cerrar</Text></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <BotonEscanear tipo="vehiculo" onDatos={alLeer} />
          <Dropdown label="Marca" obligatorio value={f.marca} onChange={(v) => { set('marca', v); set('modelo', ''); }} options={marOpts} placeholder="Selecciona la marca"
            onAdd={(t) => setMarOpts([...marOpts, { marca: t, modelos: [] }])} />
          <Dropdown label="Modelo" obligatorio value={f.modelo} onChange={(v) => set('modelo', v)}
            options={(() => { const m = marOpts.find((x) => etiqueta(x) === f.marca); return (m && m.modelos) || []; })()}
            placeholder={f.marca ? 'Selecciona el modelo' : 'Primero elige la marca'} deshabilitado={!f.marca}
            textoVacio="Esta marca no tiene modelos. Agrega uno."
            onAdd={(t) => setMarOpts(marOpts.map((x) => (etiqueta(x) === f.marca ? { marca: etiqueta(x), modelos: [...((x && x.modelos) || []), t] } : x)))} />
          <Text style={lbl}>Año *</Text><TextInput style={inp} value={String(f.anio || '')} onChangeText={(v) => set('anio', v.replace(/\D/g, '').slice(0, 4))} keyboardType="numeric" placeholder="ej. 2018" />
          <Text style={lbl}>Placa *</Text><TextInput style={inp} value={f.plate} onChangeText={(v) => set('plate', v)} autoCapitalize="characters" />
          <Text style={lbl}>VIN / Serial de carrocería (opcional)</Text><TextInput style={inp} value={f.vin} onChangeText={(v) => set('vin', v)} autoCapitalize="characters" placeholder="ej. 8XAUZ5CD9M0012345" />
          <Text style={lbl}>Color *</Text><TextInput style={inp} value={f.color} onChangeText={(v) => set('color', v)} />
          <Dropdown label="Tipo de vehículo" value={f.tipoVeh} options={TIPO_VEH} onChange={(v) => set('tipoVeh', v)} />
          <View style={{ backgroundColor: '#EAF1FF', borderRadius: 12, padding: 12, marginTop: 16 }}>
            <Text style={{ fontSize: 12.5, color: '#2a4a8a', lineHeight: 18 }}>Si tu vehículo ya estaba registrado en el taller a nombre de otra persona, se pasará a tu nombre siempre que la placa y el VIN / serial (o marca, modelo, año y color) coincidan con el registro.</Text>
          </View>
          <TouchableOpacity disabled={guardando} onPress={guardar} style={{ backgroundColor: '#F5B700', borderRadius: 14, padding: 15, marginTop: 18, opacity: guardando ? 0.6 : 1 }}>
            {guardando ? <ActivityIndicator color="#16191d" /> : <Text style={{ textAlign: 'center', fontWeight: '900', fontSize: 16, color: '#16191d' }}>Guardar vehículo</Text>}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </ModalKB>
  );
}

// "Mis vehículos": lista de los vehículos del cliente con el botón de agregar FIJO arriba (no hay que bajar aunque tenga muchos)
export function ListaMisVehiculos({ visible, onClose, vehiculos, onAgregar }) {
  return (
    <ModalKB visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#f6f7f9' }}>
        <View style={{ paddingTop: 44, paddingBottom: 12, paddingHorizontal: 16, backgroundColor: '#16191d', flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: '#fff', fontWeight: '900', fontSize: 18 }}>🚗 Mis vehículos ({(vehiculos || []).length})</Text>
          <TouchableOpacity onPress={onClose}><Text style={{ color: '#F5B700', fontWeight: '800', fontSize: 15 }}>Cerrar</Text></TouchableOpacity>
        </View>
        <View style={{ padding: 14, paddingBottom: 6 }}>
          <TouchableOpacity onPress={onAgregar} style={{ backgroundColor: '#F5B700', borderRadius: 14, padding: 14 }}>
            <Text style={{ textAlign: 'center', fontWeight: '900', fontSize: 15, color: '#16191d' }}>➕ Agregar nuevo vehículo</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 14, paddingTop: 6, paddingBottom: 40 }}>
          {(vehiculos || []).length ? vehiculos.map((v) => (
            <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 12, padding: 12, marginTop: 8, borderWidth: 1, borderColor: '#eceff3' }}>
              <Text style={{ fontSize: 26 }}>🚗</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', fontSize: 14.5, color: '#16191d' }}>{v.model || ((v.marca || '') + ' ' + (v.modelo || ''))}</Text>
                <Text style={{ fontSize: 12.5, color: '#6b7480', marginTop: 2 }}>{v.plate}{v.color ? ' · ' + v.color : ''}{v.tipoVeh ? ' · ' + v.tipoVeh : ''}</Text>
                {v.recepcion && !v.cerrada ? <Text style={{ fontSize: 11.5, color: '#b45309', fontWeight: '800', marginTop: 2 }}>🔧 En el taller</Text> : null}
              </View>
            </View>
          )) : <Text style={{ color: '#6b7480', textAlign: 'center', marginTop: 30 }}>Aún no has registrado ningún vehículo.{'\n'}Toca "Agregar nuevo vehículo".</Text>}
        </ScrollView>
      </View>
    </ModalKB>
  );
}
