const appJson = require('./app.json');

const expo = appJson.expo;

module.exports = {
  expo: {
    ...expo,
    ios: {
      ...expo.ios,
      googleServicesFile: process.env.GOOGLE_SERVICE_INFO_PLIST ?? expo.ios.googleServicesFile,
    },
    android: {
      ...expo.android,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? expo.android.googleServicesFile,
    },
  },
};
