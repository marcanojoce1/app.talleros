import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Image, Modal } from 'react-native';
import { compartirActaPDF, abrirEnNavegador } from './acta';

export const normPlaca = (p) => String(p || '').replace(/[\s-]/g, '').toUpperCase();

// Todas las visitas de un vehículo (por placa): los trabajos ya cobrados (más reciente primero)
// y, si existe, el trabajo ya TERMINADO que espera cobro (mientras está en reparación todavía no aparece; al cobrar pasa a ser un trabajo cobrado).
export function visitasDeVehiculo(placa, history, vehicles) {
  const np = normPlaca(placa);
  if (!np) return [];
  const cerradas = (history || []).filter((h) => normPlaca(h.placa) === np).map((h) => ({ ...h, _tipo: 'hist' }));
  const abiertos = (vehicles || []).filter((v) => normPlaca(v.plate) === np && !v.cerrada && v.recepcion && v.status === 'term').map((v) => ({
    id: 'abierto-' + v.id, vehId: v.id, _tipo: 'abierto', fecha: (v.recepcion && v.recepcion.fecha) || '', cliente: v.owner, veh: v.model, placa: v.plate,
    trabajo: v.motivo || (v.recepcion && v.recepcion.trabajo) || '', mech: v.mech || '—', mechsExtra: v.mechsExtra || [], advances: v.advances || [],
    recepcion: v.recepcion, damages: v.recepDamages || [], numOrden: v.numOrden, ingreso: v.ingreso,
  }));
  return [...abiertos, ...cerradas];
}

const mon = (cur, n) => cur + ' ' + (+n || 0).toLocaleString('es-VE');
const fotosAv = (a) => (a && Array.isArray(a.fotos) && a.fotos.length ? a.fotos : a && a.foto ? [a.foto] : []);

// Pantalla "Historial de vehículo": una sola lista con todas las veces que llegó el carro.
// Al tocar una visita se abre el detalle completo de ese trabajo.
export function HistorialVehiculo({ visible, onClose, placa, history, vehicles, tallerId, cur = 'Bs.', renderExtra, esCliente }) {
  const [sel, setSel] = useState(null);
  const lista = visitasDeVehiculo(placa, history, vehicles);
  const primero = lista[0] || {};
  const mecs = [...new Set(lista.flatMap((x) => [x.mech, ...(x.mechsExtra || [])]).filter((m) => m && m !== '—'))];
  const abrirPDF = (x, tipo) => {
    const veh = { id: x.vehId, model: x.veh, plate: x.placa, numOrden: x.numOrden, histId: x._tipo === 'hist' ? x.id : undefined };
    return tipo === 'ver' ? abrirEnNavegador(tallerId, veh, 'trabajo') : compartirActaPDF(tallerId, veh, tipo);
  };
  const cerrar = () => { setSel(null); onClose && onClose(); };

  return (
    <Modal visible={!!visible} transparent animationType="slide" onRequestClose={() => (sel ? setSel(null) : cerrar())}>
      <View style={st.wrap}><View style={st.card}>
        {!sel ? (
          <>
            <View style={st.head}>
              <Text style={st.h}>🚗 Historial de vehículo</Text>
              <TouchableOpacity onPress={cerrar}><Text style={st.x}>✕</Text></TouchableOpacity>
            </View>
            <Text style={st.muted}>{primero.veh || ''} · {placa}</Text>
            <Text style={st.muted}>Ha llegado {lista.length} {lista.length === 1 ? 'vez' : 'veces'}{mecs.length ? ' · Mecánicos: ' + mecs.join(', ') : ''}</Text>
            <ScrollView style={{ maxHeight: 520 }}>
              {!lista.length ? <Text style={[st.muted, { marginTop: 14 }]}>Este vehículo aún no tiene visitas registradas.</Text> : null}
              {lista.map((x, i) => (
                <TouchableOpacity key={String(x.id) + i} style={st.visita} activeOpacity={0.75} onPress={() => setSel(x)}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={st.vf}>📅 {x.fecha || '—'}{x.numOrden ? ' · OS' + String(x.numOrden).padStart(4, '0') : ''}</Text>
                    {x._tipo === 'abierto' ? <Text style={st.enCurso}>Terminado · por cobrar</Text> : <Text style={st.vt}>{mon(cur, x.total || x.costo)}</Text>}
                  </View>
                  <Text style={st.vtrab}>🔧 {x.trabajo || 'Sin descripción'}</Text>
                  <Text style={st.muted}>Mecánico: {x.mech || '—'}{(x.mechsExtra || []).length ? ' + ' + x.mechsExtra.join(', ') : ''}</Text>
                  <Text style={st.muted}>Cliente: {x.cliente || '—'}</Text>
                  <Text style={st.tocar}>Toca para más detalle ›</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        ) : (
          <>
            <View style={st.head}>
              <TouchableOpacity onPress={() => setSel(null)}><Text style={st.back}>‹ Volver</Text></TouchableOpacity>
              <TouchableOpacity onPress={cerrar}><Text style={st.x}>✕</Text></TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 560 }}>
              <Text style={st.h}>{sel.veh} · {sel.placa}</Text>
              <Fila k="Fecha de llegada" v={sel.fecha || (sel.ingreso || '—')} />
              {sel.numOrden ? <Fila k="Orden" v={'OS' + String(sel.numOrden).padStart(4, '0')} /> : null}
              <Fila k="Cliente" v={sel.cliente || '—'} />
              <Fila k="Recepcionó" v={(sel.recepcion && (sel.recepcion.recibidoPor || sel.recepcion.recepcionista)) || 'Administración'} />
              <Fila k="Mecánico(s)" v={(sel.mech || '—') + ((sel.mechsExtra || []).length ? ' + ' + sel.mechsExtra.join(', ') : '')} />
              <Fila k="Motivo / trabajo" v={sel.trabajo || '—'} />
              {sel.recepcion && sel.recepcion.obs ? <Fila k="Observaciones" v={sel.recepcion.obs} /> : null}
              {sel.recepcion && sel.recepcion.km ? <Fila k="Kilometraje" v={sel.recepcion.km + ' km'} /> : null}
              {(sel.damages || []).length ? <Fila k="Daños en recepción" v={sel.damages.length + ' registrado(s)'} /> : null}

              {(sel.advances || []).length ? <Text style={st.sec}>Avances registrados</Text> : null}
              {(sel.advances || []).filter((a) => a.type !== 'recep').map((a, i) => (
                <View key={i} style={st.av}>
                  <Text style={st.avT}>{a.t}</Text>
                  <Text style={st.muted}>{a.m}{a.ago ? ' · ' + a.ago : ''}</Text>
                  {fotosAv(a).map((u, k) => (
                    <View key={k}>
                      <Image source={{ uri: u }} style={st.foto} />
                      {a.fotosTxt && a.fotosTxt[k] ? <Text style={st.fotoTxt}>💬 {a.fotosTxt[k]}</Text> : null}
                    </View>
                  ))}
                </View>
              ))}

              {(sel.materiales || []).length ? <Text style={st.sec}>Repuestos y materiales</Text> : null}
              {(sel.materiales || []).map((m, i) => (
                <View key={i} style={st.fila}><Text style={{ flex: 1, fontSize: 12.5 }}>{m.nombre}{(+m.cant || 1) > 1 ? ' x' + m.cant : ''}</Text>{m.delCliente ? <Text style={{ fontWeight: '700', fontSize: 11.5, color: '#2563EB' }}>Suministrado por el cliente</Text> : <Text style={{ fontWeight: '700', fontSize: 12.5 }}>{mon(cur, (+m.precio || 0) * (+m.cant || 1))}</Text>}</View>
              ))}

              {sel._tipo === 'hist' ? (
                <>
                  <Text style={st.sec}>Cobro</Text>
                  {sel.montoServicio != null ? <Fila k="Servicio / mano de obra" v={mon(cur, sel.montoServicio)} /> : null}
                  {+sel.totalMateriales ? <Fila k="Materiales" v={mon(cur, sel.totalMateriales)} /> : null}
                  <Fila k="Total" v={mon(cur, sel.total || sel.costo)} />
                  <Fila k="Pagado" v={mon(cur, sel.pagado)} />
                  <Fila k="Saldo" v={mon(cur, sel.saldo)} />
                </>
              ) : null}

              {esCliente ? (
                <>
                  <TouchableOpacity style={[st.btn, { backgroundColor: '#16191d' }]} onPress={() => abrirPDF(sel, 'ver')}><Text style={st.btnT}>🌐 Ver acta con trabajo realizado</Text></TouchableOpacity>
                  <TouchableOpacity style={[st.btn, { backgroundColor: '#2563EB' }]} onPress={() => abrirPDF(sel, 'trabajo')}><Text style={st.btnT}>📋 Compartir trabajo realizado (PDF)</Text></TouchableOpacity>
                  <TouchableOpacity style={[st.btn, { backgroundColor: '#16A34A' }]} onPress={() => abrirPDF(sel, 'acta')}><Text style={st.btnT}>📄 Compartir acta de recepción (PDF)</Text></TouchableOpacity>
                </>
              ) : (
                <>
              <TouchableOpacity style={[st.btn, { backgroundColor: '#16191d' }]} onPress={() => abrirPDF(sel, 'ver')}><Text style={st.btnT}>🌐 Avances realizados</Text></TouchableOpacity>
              <TouchableOpacity style={[st.btn, { backgroundColor: '#16A34A' }]} onPress={() => abrirPDF(sel, 'acta')}><Text style={st.btnT}>📄 Compartir acta (PDF)</Text></TouchableOpacity>
              <TouchableOpacity style={[st.btn, { backgroundColor: '#2563EB' }]} onPress={() => abrirPDF(sel, 'trabajo')}><Text style={st.btnT}>📋 Trabajo realizado con fotos (PDF)</Text></TouchableOpacity>
                </>
              )}
              {renderExtra ? renderExtra(sel, cerrar) : null}
              <View style={{ height: 12 }} />
            </ScrollView>
          </>
        )}
      </View></View>
    </Modal>
  );
}

function Fila({ k, v }) {
  return (<View style={st.fila}><Text style={st.k}>{k}</Text><Text style={st.v}>{v}</Text></View>);
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(0,0,0,.45)', justifyContent: 'flex-end' },
  card: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, maxHeight: '92%' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  h: { fontSize: 17, fontWeight: '800', color: '#16191d' },
  x: { fontSize: 20, color: '#6b7480', paddingHorizontal: 6 },
  back: { fontSize: 15, fontWeight: '800', color: '#2563EB' },
  muted: { color: '#6b7480', fontSize: 12.5, marginTop: 3 },
  visita: { borderWidth: 1, borderColor: '#e7e9ec', borderRadius: 12, padding: 12, marginTop: 10, backgroundColor: '#fafbfc' },
  vf: { fontWeight: '800', fontSize: 13.5, color: '#16191d' },
  vt: { fontWeight: '700', fontSize: 13 },
  vtrab: { fontSize: 13.5, marginTop: 5, color: '#16191d' },
  enCurso: { color: '#D97706', fontWeight: '800', fontSize: 12 },
  tocar: { color: '#2563EB', fontWeight: '700', fontSize: 12.5, marginTop: 8 },
  sec: { fontSize: 14, fontWeight: '800', marginTop: 16, marginBottom: 4, color: '#16191d' },
  fila: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#eef0f2', gap: 10 },
  k: { color: '#6b7480', fontSize: 12.5 },
  v: { fontWeight: '700', fontSize: 12.5, flex: 1, textAlign: 'right', color: '#16191d' },
  av: { paddingVertical: 8, borderBottomWidth: 1, borderColor: '#eef0f2' },
  avT: { fontWeight: '700', fontSize: 13, color: '#16191d' },
  foto: { width: '100%', height: 190, borderRadius: 10, marginTop: 8, backgroundColor: '#eef0f2' },
  fotoTxt: { fontSize: 12, color: '#3a4048', marginTop: 3 },
  btn: { borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 10 },
  btnT: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
