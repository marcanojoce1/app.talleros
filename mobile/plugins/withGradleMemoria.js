// Evita el error "Metaspace / OutOfMemoryError" de Gradle al compilar (Expo SDK 54 necesita más memoria)
// y desactiva el análisis "lint" del release, que no hace falta para generar el APK/AAB y consume mucha memoria.
const { withGradleProperties, withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = function withGradleMemoria(config) {
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const poner = (key, value) => {
      const i = props.findIndex((p) => p.type === 'property' && p.key === key);
      if (i >= 0) props[i].value = value; else props.push({ type: 'property', key, value });
    };
    poner('org.gradle.jvmargs', '-Xmx4096m -XX:MaxMetaspaceSize=1536m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8');
    poner('org.gradle.daemon', 'true');
    poner('android.enableMinifyInReleaseBuilds', 'true');
    poner('android.enableShrinkResourcesInReleaseBuilds', 'true');
    poner('kotlin.daemon.jvmargs', '-Xmx2048m -XX:MaxMetaspaceSize=1024m');
    return cfg;
  });
  config = withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    // R8 con optimización completa (lo que pide Google Play): el archivo por defecto de Android "proguard-android.txt"
    // trae -dontoptimize (solo reduce/ofusca); "proguard-android-optimize.txt" sí optimiza código y mejora memoria/rendimiento.
    g = g.replace(/getDefaultProguardFile\((['"])proguard-android\.txt\1\)/g, 'getDefaultProguardFile("proguard-android-optimize.txt")');
    if (!g.includes('checkReleaseBuilds')) {
      g = g.replace(/^android \{/m, 'android {\n    lint {\n        checkReleaseBuilds = false\n        abortOnError = false\n    }');
    }
    cfg.modResults.contents = g;
    return cfg;
  });
  // Reglas para que R8 no rompa los módulos de Expo que usan reflexión (opciones de expo-print, image-picker, etc.)
  // Síntoma sin estas reglas: "The 1st argument cannot be cast to type expo.modules.print.PrintOptions".
  config = withDangerousMod(config, ['android', (cfg) => {
    const f = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
    let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { t = ''; }
    if (!t.includes('TALLEROS-KEEP')) {
      t += `
# TALLEROS-KEEP: no tocar las clases de opciones/records de Expo (se leen por reflexión)
-keep class * implements expo.modules.kotlin.records.Record { *; }
-keepclassmembers class * { @expo.modules.kotlin.records.Field *; }
-keep class expo.modules.print.** { *; }
-keep class expo.modules.sharing.** { *; }
-keep class expo.modules.imagepicker.** { *; }
-keep class expo.modules.notifications.** { *; }
-keep class expo.modules.filesystem.** { *; }
-keep class expo.modules.kotlin.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
`;
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, t);
    }
    return cfg;
  }]);
  return config;
};
