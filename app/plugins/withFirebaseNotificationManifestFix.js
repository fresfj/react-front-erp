const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const CHANNEL_META = 'com.google.firebase.messaging.default_notification_channel_id';
const COLOR_META = 'com.google.firebase.messaging.default_notification_color';
const TOOLS_NS = 'http://schemas.android.com/tools';

function ensureToolsNamespace(manifest) {
  manifest.$ = manifest.$ || {};
  if (!manifest.$['xmlns:tools']) {
    manifest.$['xmlns:tools'] = TOOLS_NS;
  }
}

function replaceMeta(application, name, attr) {
  const items = application['meta-data'] || [];
  for (const item of items) {
    if (item?.$?.['android:name'] === name) {
      item.$['tools:replace'] = attr;
    }
  }
}

function withFirebaseNotificationManifestFix(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    ensureToolsNamespace(manifest);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    replaceMeta(application, CHANNEL_META, 'android:value');
    replaceMeta(application, COLOR_META, 'android:resource');
    return modConfig;
  });
}

module.exports = withFirebaseNotificationManifestFix;
