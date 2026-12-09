// Xcode 27 refuses to build any target whose IPHONEOS_DEPLOYMENT_TARGET is
// below 15.0, and several pods (RevenueCat, PurchasesHybridCommon, Sentry,
// RNCAsyncStorage, RNSVG) still declare 9.0-13.0 in their podspecs. This
// raises every pod target to at least MIN_TARGET in the generated Podfile's
// post_install hook, so `expo prebuild` / EAS builds keep working. It also
// works around fmt failing to compile under Xcode 27 (see below).
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const MIN_TARGET = "15.1";
const MARKER = "# withMinPodDeploymentTarget";

const SNIPPET = `
    ${MARKER}
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |bc|
        current = bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current.nil? || Gem::Version.new(current) < Gem::Version.new('${MIN_TARGET}')
          bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MIN_TARGET}'
        end
        # fmt 11.0.x's consteval format strings fail to compile under Xcode 27's
        # clang; fmt only turns consteval off below C++20, so build it as C++17.
        if target.name == 'fmt'
          bc.build_settings['CLANG_CXX_LANGUAGE_STANDARD'] = 'c++17'
        end
      end
    end
`;

module.exports = function withMinPodDeploymentTarget(config) {
  return withDangerousMod(config, [
    "ios",
    async (cfg) => {
      const podfile = path.join(cfg.modRequest.platformProjectRoot, "Podfile");
      let contents = fs.readFileSync(podfile, "utf8");
      if (!contents.includes(MARKER)) {
        // Insert after react_native_post_install(...), which resets every
        // pod's CLANG_CXX_LANGUAGE_STANDARD and would undo the fmt override.
        const rnCall = /react_native_post_install\([\s\S]*?\n\s*\)\n/;
        if (!rnCall.test(contents)) {
          throw new Error(
            "withMinPodDeploymentTarget: react_native_post_install call not found in Podfile"
          );
        }
        contents = contents.replace(rnCall, (m) => m + SNIPPET);
        fs.writeFileSync(podfile, contents);
      }
      return cfg;
    },
  ]);
};
