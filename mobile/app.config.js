// Configuración dinámica: lee app.json y, si APP_VARIANT=play, genera la versión para Google Play
// (sin el permiso de instalar APK, sin actualizador interno y con firma de subida).
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const esPlay = process.env.APP_VARIANT === 'play';
  const out = { ...config, extra: { ...(config.extra || {}), variant: esPlay ? 'play' : 'interna' } };
  out.plugins = [...(config.plugins || []), './plugins/withGradleMemoria.js'];

  // Variante de PRUEBA: se instala al lado de la app real (otro paquete), sin desinstalar nada.
  if (process.env.APP_VARIANT === 'prueba') {
    out.name = 'TallerOS Prueba';
    out.scheme = 'talleros-prueba'; // para que no choque con la app real al abrir enlaces de invitación
    out.android = { ...(config.android || {}), package: 'com.talleros.app.prueba' };
  }

  if (esPlay) {
    // versionCode de Google Play: sube solo con build-play.ps1 (cada subida a Play debe llevar un número mayor)
    let versionCode = 1;
    try { versionCode = JSON.parse(fs.readFileSync(path.join(__dirname, 'play-version.json'), 'utf8')).versionCode || 1; } catch (e) { /* primera vez */ }
    out.extra = { ...out.extra, versionCode };
    out.android = {
      ...(config.android || {}),
      versionCode,
      permissions: (config.android.permissions || []).filter((p) => p !== 'REQUEST_INSTALL_PACKAGES'),
      blockedPermissions: [
        'android.permission.REQUEST_INSTALL_PACKAGES', // Play no permite que la app instale APK por su cuenta
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ],
    };
    out.plugins = [...out.plugins, './plugins/withPlaySigning.js'];
  }
  return out;
};
