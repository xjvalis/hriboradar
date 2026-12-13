// Apps built with the iOS 27 SDK (Xcode 27) must adopt the UIScene life
// cycle, or UIKit terminates them at launch ("UIScene life cycle is required
// for apps built with this SDK"). Expo SDK 54's AppDelegate template still
// creates its window in application(_:didFinishLaunchingWithOptions:), so this
// plugin rewrites the generated AppDelegate.swift and Info.plist:
//
// - didFinishLaunching only records the launch options;
// - SceneDelegate creates the window from the connecting UIWindowScene, then
//   AppDelegate.startApp(in:) starts React Native and calls
//   super.didFinishLaunching (which runs the Expo subscribers) in the same
//   order the template did. expo-dev-launcher's subscriber needs the window
//   to exist by then, or it hits a fatalError;
// - URLs, universal links and scene activity changes are forwarded to the app
//   delegate, since UIKit no longer calls the app-level methods for them.
//
// Remove this plugin once the Expo SDK template adopts UIScene itself.
const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");

const MARKER = "// withSceneDelegate";

const DID_FINISH_LAUNCHING =
  /  public override func application\(\n    _ application: UIApplication,\n    didFinishLaunchingWithOptions[\s\S]*?return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)\n  }\n/;

const NEW_DID_FINISH_LAUNCHING = `  ${MARKER}
  // React Native starts from SceneDelegate once the window scene connects.
  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    self.launchOptions = launchOptions
    return true
  }

  @discardableResult
  func startApp(in window: UIWindow, extraLaunchOptions: [UIApplication.LaunchOptionsKey: Any]) -> Bool {
    let options = (launchOptions ?? [:]).merging(extraLaunchOptions) { _, new in new }
    launchOptions = options

    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory
    bindReactNativeFactory(factory)

    self.window = window
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: options)

    return super.application(UIApplication.shared, didFinishLaunchingWithOptions: options)
  }
`;

const SCENE_DELEGATE = `
${MARKER}
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene, let appDelegate else { return }

    // Cold launch from a URL: expose it the way launchOptions used to, so
    // Linking.getInitialURL() keeps working.
    var extra: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let url = connectionOptions.urlContexts.first?.url {
      extra[.url] = url
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.startApp(in: window, extraLaunchOptions: extra)

    if let userActivity = connectionOptions.userActivities.first {
      self.scene(scene, continue: userActivity)
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let appDelegate else { return }
    for context in URLContexts {
      var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
      options[.sourceApplication] = context.options.sourceApplication
      options[.annotation] = context.options.annotation
      _ = appDelegate.application(UIApplication.shared, open: context.url, options: options)
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = appDelegate?.application(UIApplication.shared, continue: userActivity) { _ in }
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    appDelegate?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    appDelegate?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    appDelegate?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    appDelegate?.applicationDidEnterBackground(UIApplication.shared)
  }
}
`;

function withSceneAppDelegate(config) {
  return withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== "swift") {
      throw new Error("withSceneDelegate: expected a Swift AppDelegate");
    }
    let contents = cfg.modResults.contents;
    if (contents.includes(MARKER)) return cfg;
    if (!DID_FINISH_LAUNCHING.test(contents)) {
      throw new Error(
        "withSceneDelegate: didFinishLaunching in AppDelegate.swift doesn't match the expected Expo template"
      );
    }
    contents = contents.replace(DID_FINISH_LAUNCHING, NEW_DID_FINISH_LAUNCHING);
    cfg.modResults.contents = contents + SCENE_DELEGATE;
    return cfg;
  });
}

function withSceneManifest(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate",
          },
        ],
      },
    };
    return cfg;
  });
}

module.exports = function withSceneDelegate(config) {
  return withSceneManifest(withSceneAppDelegate(config));
};
