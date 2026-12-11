// Fecha y hora legible para actas/PDF. Los talleres están en Venezuela (UTC-4).
function fmtFH(ms, tz) {
  if (!ms) return '';
  try {
    const d = new Date(Number(ms));
    const f = new Intl.DateTimeFormat('es-VE', { timeZone: tz || 'America/Caracas', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
    return f.format(d).replace(',', '').replace(/\s+/g, ' ');
  } catch (e) { return ''; }
}
// Un avance de "Avance del trabajo: 80%" (se guarda cada vez que se mueve la barra)
function porcentajeDe(a) {
  const m = a && a.type === 'estado' && typeof a.t === 'string' ? a.t.match(/Avance del trabajo:\s*(\d+)\s*%/i) : null;
  return m ? Number(m[1]) : null;
}
module.exports = { fmtFH, porcentajeDe };
