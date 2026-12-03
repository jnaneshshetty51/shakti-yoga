/**
 * iOS 27 asserts at launch ("NoSceneLifecycleAdoption") unless the app uses
 * the UIScene life cycle. Expo 57 ships `ExpoAppSceneDelegate` for this, but
 * the generated AppDelegate still creates its own window, so a build made with
 * Xcode 27 crashes on open. This plugin:
 *   1. registers EXExpoAppSceneDelegate in Info.plist (UIApplicationSceneManifest)
 *   2. makes AppDelegate an ExpoReactNativeFactoryProvider and stops it from
 *      creating the window — the scene delegate does that now.
 * Remove once the Expo template does this itself (check `npx expo prebuild`).
 */
const { withInfoPlist, withAppDelegate } = require("expo/config-plugins");

const WINDOW_BLOCK =
  /\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\(\n\s*withModuleName: "main",\n\s*in: window,\n\s*launchOptions: launchOptions\)\n#endif\n/;

module.exports = function withSceneLifecycle(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "EXExpoAppSceneDelegate",
          },
        ],
      },
    };
    return cfg;
  });

  return withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== "swift") {
      throw new Error("withSceneLifecycle expects a Swift AppDelegate");
    }
    let src = cfg.modResults.contents;
    if (!src.includes("ExpoReactNativeFactoryProvider")) {
      src = src.replace(
        "class AppDelegate: ExpoAppDelegate {",
        "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {"
      );
    }
    if (WINDOW_BLOCK.test(src)) {
      src = src.replace(
        WINDOW_BLOCK,
        "\n    // Window + React Native start in ExpoAppSceneDelegate (scene life cycle, iOS 27).\n"
      );
    }
    if (!src.includes("ExpoReactNativeFactoryProvider") || src.includes("UIScreen.main.bounds")) {
      throw new Error(
        "withSceneLifecycle: AppDelegate template changed — update plugins/withSceneLifecycle.js"
      );
    }
    cfg.modResults.contents = src;
    return cfg;
  });
};
