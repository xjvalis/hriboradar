// Wraps app.json so the Meta (Facebook) SDK config plugin is only added when
// its keys exist. The plugin writes the App ID / Client Token into Info.plist
// at prebuild time and fails without them, so a checkout without the keys
// (CI, a new machine, local dev) must still build - the app then simply runs
// with Meta tracking off (see src/analytics.ts). Set META_APP_ID and
// META_CLIENT_TOKEN in mobile/.env (or as EAS secrets) before a release build.
module.exports = ({ config }) => {
  const appId = process.env.META_APP_ID;
  const clientToken = process.env.META_CLIENT_TOKEN;
  const plugins = [...(config.plugins ?? [])];
  if (appId && clientToken) {
    plugins.push([
      "react-native-fbsdk-next",
      {
        appID: appId,
        clientToken,
        displayName: "Hřiboradar",
        // Off until the user consents in-app: the JS side turns these on
        // after the consent + ATT flow, never at launch.
        isAutoInitEnabled: false,
        autoLogAppEventsEnabled: false,
        advertiserIDCollectionEnabled: false,
        scheme: `fb${appId}`,
      },
    ]);
  }
  return { ...config, plugins };
};
