// @vitest-environment node
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { describe, expect, it, vi } from "vitest";
import { buildAasa, readIosBundleId } from "../scripts/generate-aasa.mjs";

/**
 * Guards the app identity values used by the native shells.
 *
 * iOS and desktop have separate bundle identifiers. The iOS identifier must
 * remain aligned across Capacitor, Xcode and the Universal Links configuration.
 */

/* eslint-disable no-undef -- __dirname is provided by the Vitest transform */
const root = join(__dirname, "..");
/* eslint-enable no-undef */
const read = (path) => readFileSync(join(root, path), "utf8");
const readJson = (path) => JSON.parse(read(path));

const tauri = readJson("src-tauri/tauri.conf.json");
const capacitor = readJson("capacitor.config.json");
const manifest = readJson("public/manifest.json");
const iosVersion = readJson("ios/version.json").version;
const desktopVersion = readJson("package.json").version;
const pbxproj = read("ios/App/App.xcodeproj/project.pbxproj");
const infoPlist = read("ios/App/App/Info.plist");

const plistValue = (key) => {
  const match = new RegExp(`<key>${key}</key>\\s*<(string|true|false)>([^<]*)<`).exec(infoPlist);
  return match ? match[2] : undefined;
};

describe("app identity", () => {
  it("keeps the iOS bundle id aligned without changing the desktop identifier", () => {
    expect(capacitor.appId).toBe("com.ducatapp.ducat");
    expect(tauri.identifier).toBe("app.ducat");
    const identifiers = [...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((match) => match[1]);
    expect(identifiers.length).toBeGreaterThan(0);
    // The widget extension's id must sit under the app's.
    for (const identifier of identifiers) expect([capacitor.appId, `${capacitor.appId}.widget`]).toContain(identifier);
    expect(identifiers).toContain(capacitor.appId);
    expect(readIosBundleId()).toBe(capacitor.appId);
    const appId = `TESTTEAM123.${capacitor.appId}`;
    const aasa = buildAasa({ teamId: "TESTTEAM123", bundleId: readIosBundleId() });
    expect(aasa.applinks.details[0].appIDs).toContain(appId);
    expect(aasa.webcredentials.apps).toContain(appId);
  });

  it("uses one display name everywhere", () => {
    expect(capacitor.appName).toBe(tauri.productName);
    expect(manifest.name).toBe(tauri.productName);
    expect(manifest.short_name).toBe(tauri.productName);
    expect(plistValue("CFBundleDisplayName")).toBe(tauri.productName);
    expect(tauri.app.windows[0].title).toBe(tauri.productName);
  });

  it("keeps the Xcode marketing version aligned with the independent iOS version", () => {
    const versions = [...pbxproj.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((match) => match[1]);
    expect(versions.length).toBeGreaterThan(0);
    expect(iosVersion).toMatch(/^\d+\.\d+\.\d+$/);
    for (const version of versions) expect(version).toBe(iosVersion);
  });
});

describe("iOS version automation", () => {
  it("chooses the next number across processed builds and paginated uploads", async () => {
    const { nextBuildNumber } = await import("../scripts/next-ios-build-number.mjs");
    const fetchImpl = vi.fn(async (url, options) => {
      expect(options.headers.Authorization).toBe("Bearer test-token");
      const request = new URL(url);
      let body;
      if (request.pathname === "/v1/apps") {
        expect(request.searchParams.get("filter[bundleId]")).toBe(capacitor.appId);
        body = { data: [{ id: "app-id", attributes: { bundleId: capacitor.appId } }] };
      } else if (request.pathname.endsWith("/buildUploads")) {
        body = request.searchParams.has("cursor")
          ? { data: [{ attributes: { cfBundleVersion: "620" } }] }
          : { data: [{ attributes: { cfBundleVersion: "619" } }], links: { next: "https://api.appstoreconnect.apple.com/v1/apps/app-id/buildUploads?cursor=next" } };
      } else {
        body = { data: [{ attributes: { version: "618" } }] };
      }
      return { ok: true, json: async () => body };
    });
    expect(await nextBuildNumber({ token: "test-token", bundleId: capacitor.appId, fetchImpl })).toBe(621);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("fails closed when App Store Connect is unavailable or returns unsupported build numbers", async () => {
    const { nextBuildNumber } = await import("../scripts/next-ios-build-number.mjs");
    const options = { token: "test", bundleId: capacitor.appId };
    await expect(nextBuildNumber({ ...options, fetchImpl: async () => ({ ok: false, status: 403 }) })).rejects.toThrow("HTTP 403");
    const fetchImpl = async (url) => ({
      ok: true,
      json: async () => new URL(url).pathname === "/v1/apps"
        ? { data: [{ id: "app-id", attributes: { bundleId: capacitor.appId } }] }
        : { data: [{ attributes: { cfBundleVersion: "1.2", version: "1.2" } }] },
    });
    await expect(nextBuildNumber({ ...options, fetchImpl })).rejects.toThrow("not a supported integer");
  });

  it("keeps the known minimum and rejects pagination outside App Store Connect", async () => {
    const { nextBuildNumber } = await import("../scripts/next-ios-build-number.mjs");
    const options = { token: "test", bundleId: capacitor.appId };
    const fetchImpl = async (url) => ({
      ok: true,
      json: async () => new URL(url).pathname === "/v1/apps"
        ? { data: [{ id: "app-id", attributes: { bundleId: capacitor.appId } }] }
        : { data: [] },
    });
    expect(await nextBuildNumber({ ...options, fetchImpl })).toBe(618);
    await expect(nextBuildNumber({ ...options, fetchImpl: async () => ({
      ok: true, json: async () => ({ data: [], links: { next: "https://example.com/next" } }),
    }) })).rejects.toThrow("Invalid App Store Connect pagination URL");
  });

  it("syncs iOS independently and leaves it unchanged when the desktop version bumps", () => {
    const temp = mkdtempSync(join(tmpdir(), "ducat-versions-"));
    try {
      for (const file of [
        "scripts/sync-ios-version.mjs", "scripts/bump-version.mjs", "ios/version.json",
        "ios/App/App.xcodeproj/project.pbxproj", "package.json", "package-lock.json",
        "src-tauri/Cargo.toml", "src-tauri/Cargo.lock",
      ]) {
        const target = join(temp, file);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(root, file), target);
      }
      const project = join(temp, "ios/App/App.xcodeproj/project.pbxproj");
      const stale = readFileSync(project, "utf8").replace(/(MARKETING_VERSION = )[^;]+;/g, (_, prefix) => `${prefix}9.8.7;`);
      writeFileSync(project, stale);
      execFileSync(process.execPath, [join(temp, "scripts/sync-ios-version.mjs")], {
        cwd: temp,
        env: { ...process.env, IOS_BUILD_NUMBER: "42" },
      });
      const synced = readFileSync(project, "utf8");
      expect(synced).toContain(`MARKETING_VERSION = ${iosVersion};`);
      expect(synced).toContain("CURRENT_PROJECT_VERSION = 42;");

      const previousVersion = JSON.parse(readFileSync(join(temp, "package.json"), "utf8")).version;
      execFileSync(process.execPath, [join(temp, "scripts/bump-version.mjs")], { cwd: temp });
      expect(JSON.parse(readFileSync(join(temp, "package.json"), "utf8")).version).not.toBe(previousVersion);
      expect(readFileSync(project, "utf8")).toBe(synced);
      expect(JSON.parse(readFileSync(join(temp, "ios/version.json"), "utf8")).version).toBe(iosVersion);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it.each([["mobile", iosVersion], ["desktop", desktopVersion], ["production", desktopVersion]])(
    "shows the correct version in %s mode",
    async (mode, expected) => {
      vi.stubEnv("MODE", mode);
      vi.resetModules();
      try {
        const { APP_VERSION } = await import("../src/utils/appVersion.js");
        expect(APP_VERSION).toBe(expected);
      } finally {
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    }
  );
});

describe("iOS submission requirements", () => {
  it("declares no non-exempt encryption", () => {
    expect(infoPlist).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  });

  it("declares Face ID usage description and compiles the native plugins, adaptive webview and privacy overlay", () => {
    expect(plistValue("NSFaceIDUsageDescription")).toBeTruthy();
    expect(existsSync(join(root, "ios/App/App/BiometricAuthPlugin.swift"))).toBe(true);
    expect(existsSync(join(root, "ios/App/App/NativeFeaturesPlugin.swift"))).toBe(true);
    expect(existsSync(join(root, "ios/App/App/MainViewController.swift"))).toBe(true);
    expect(pbxproj).toContain("BiometricAuthPlugin.swift in Sources");
    expect(pbxproj).toContain("NativeFeaturesPlugin.swift in Sources");
    expect(pbxproj).toContain("MainViewController.swift in Sources");
    const mainVc = read("ios/App/App/MainViewController.swift");
    expect(mainVc).toContain("BiometricAuthPlugin()");
    expect(mainVc).toContain("NativeFeaturesPlugin()");
    expect(mainVc).toContain(".systemBackground");
    const nativeFeatures = read("ios/App/App/NativeFeaturesPlugin.swift");
    expect(nativeFeatures).toContain("UNUserNotificationCenterDelegate");
    expect(nativeFeatures).toContain("consumePendingRoute");
    const splashContents = read("ios/App/App/Assets.xcassets/Splash.imageset/Contents.json");
    expect(splashContents).toContain('"value": "dark"');
    expect(capacitor.ios.backgroundColor).toBeUndefined();
    expect(capacitor.plugins?.SplashScreen?.backgroundColor).toBeUndefined();
    const sceneDelegate = read("ios/App/App/SceneDelegate.swift");
    expect(sceneDelegate).toContain("MainViewController()");
    expect(sceneDelegate).toContain("sceneWillResignActive");
    expect(sceneDelegate).toContain("UIVisualEffectView");
    expect(sceneDelegate).toContain("performActionFor shortcutItem");
    expect(infoPlist).toContain("UIApplicationShortcutItems");
    expect(infoPlist).toContain("app.ducat.quick-expense");
    expect(infoPlist).toContain("app.ducat.quick-income");
    const iosWorkflow = read(".github/workflows/ios.yml");
    expect(iosWorkflow).toContain("NativeFeaturesPlugin.swift");
    expect(iosWorkflow).toContain("NSFaceIDUsageDescription");
  });

  it("is a finance app for iPhone and iPad", () => {
    expect(plistValue("LSApplicationCategoryType")).toBe("public.app-category.finance");
    expect(pbxproj).toMatch(/TARGETED_DEVICE_FAMILY = "1,2";/);
    const orientations = /<key>UISupportedInterfaceOrientations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(infoPlist)?.[1] ?? "";
    expect(orientations).toContain("UIInterfaceOrientationPortrait");
    expect(orientations).not.toContain("Landscape");
    const ipad = /<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(infoPlist)?.[1] ?? "";
    expect(ipad).toContain("UIInterfaceOrientationLandscapeLeft");
  });

  it("ships a privacy manifest as a bundle resource", () => {
    expect(existsSync(join(root, "ios/App/App/PrivacyInfo.xcprivacy"))).toBe(true);
    expect(pbxproj).toContain("PrivacyInfo.xcprivacy in Resources");
    const privacy = read("ios/App/App/PrivacyInfo.xcprivacy");
    for (const api of ["NSPrivacyAccessedAPICategoryUserDefaults", "NSPrivacyAccessedAPICategoryFileTimestamp"]) {
      expect(privacy).toContain(api);
    }
    for (const dataType of [
      "NSPrivacyCollectedDataTypeEmailAddress",
      "NSPrivacyCollectedDataTypeName",
      "NSPrivacyCollectedDataTypeUserID",
      "NSPrivacyCollectedDataTypeOtherFinancialInfo",
      "NSPrivacyCollectedDataTypeOtherUserContent",
    ]) {
      expect(privacy).toContain(dataType);
    }
    expect(privacy).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  });

  it("registers the deep-link scheme the app handles", () => {
    const urlScheme = infoPlist.match(/<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>([^<]+)<\/string>/)?.[1];
    // URL schemes are case-insensitive; src/platform/deepLinks.js matches `ducat:`.
    expect(urlScheme?.toLowerCase()).toBe("ducat");
  });

  it("builds the native tab bar navigation and registers its plugin", () => {
    expect(existsSync(join(root, "ios/App/App/NativeTabBarNavigation.swift"))).toBe(true);
    expect(pbxproj).toContain("NativeTabBarNavigation.swift in Sources");
    expect(read("ios/App/App/MainViewController.swift")).toContain("registerPluginInstance(NativeNavigationPlugin())");
    const scene = read("ios/App/App/SceneDelegate.swift");
    // Installed at launch on iPhone with iOS 27+ (bottom tab bar)...
    expect(scene).toContain("#available(iOS 27.0, *), NativeTabBarController.supportsBottomBar");
    // ...elsewhere only once the system reports a vertical bar (iOS 27.1+).
    expect(scene).toContain("#available(iOS 27.1, *)");
    expect(scene).toContain("verticalBarEdge != .unspecified");
  });

  it("embeds the widget extension and shares the App Group with it", () => {
    const group = "group.com.ducatapp.ducat";
    for (const file of ["ios/App/App/App.entitlements", "ios/App/DucatWidget/DucatWidget.entitlements"]) {
      expect(read(file)).toMatch(new RegExp(`<key>com\\.apple\\.security\\.application-groups</key>\\s*<array>\\s*<string>${group.replaceAll(".", "\\.")}</string>`));
    }
    expect(read("ios/App/App/WidgetSnapshot.swift")).toContain(`"${group}"`);
    expect(read("ios/App/DucatWidget/Info.plist")).toContain("com.apple.widgetkit-extension");
    expect(pbxproj).toContain("DucatWidgetExtension.appex in Embed Foundation Extensions");
    expect(pbxproj).toContain("DucatAppShortcuts.swift in Sources");
    // The snapshot model is compiled into both the app and the widget.
    expect(pbxproj.match(/WidgetSnapshot\.swift in Sources \*\/ = \{isa = PBXBuildFile/g)).toHaveLength(2);
    expect(pbxproj).toContain("PRODUCT_BUNDLE_IDENTIFIER = com.ducatapp.ducat.widget;");
  });

  it("signs CI release builds with the App Store profile instead of creating certificates", async () => {
    const { signReleaseManually, manualExportOptions } = await import("../scripts/ios-release-signing.mjs");
    const uuid = "12345678-1234-1234-1234-123456789ABC";
    const widgetUuid = "87654321-4321-4321-4321-CBA987654321";
    const profiles = { "com.ducatapp.ducat": uuid, "com.ducatapp.ducat.widget": widgetUuid };
    const automatic = pbxproj.match(/CODE_SIGN_STYLE = Automatic;/g).length;
    const signed = signReleaseManually(pbxproj, profiles);
    // Only the Release configurations of the app and the widget change; Debug stays automatic.
    expect(signed.match(/CODE_SIGN_STYLE = Manual;/g)).toHaveLength(2);
    expect(signed.match(/CODE_SIGN_STYLE = Automatic;/g)).toHaveLength(automatic - 2);
    expect(signed).toContain(`PROVISIONING_PROFILE_SPECIFIER = "${uuid}";`);
    expect(signed).toContain(`PROVISIONING_PROFILE_SPECIFIER = "${widgetUuid}";`);
    expect(signed).toContain('CODE_SIGN_IDENTITY = "Apple Distribution";');
    expect(() => signReleaseManually("no project here", profiles)).toThrow();
    // A widget without its profile would fall back to automatic signing on CI.
    expect(() => signReleaseManually(pbxproj, { ...profiles, "com.ducatapp.ducat.missing": uuid })).toThrow();

    const options = manualExportOptions(read("ios/ExportOptions.plist"), profiles, "TEAMID1234");
    expect(options).toMatch(/<key>signingStyle<\/key>\s*<string>manual<\/string>/);
    expect(options).not.toMatch(/<string>automatic<\/string>/);
    expect(options).toMatch(/<key>com\.ducatapp\.ducat<\/key>\s*<string>12345678-1234-1234-1234-123456789ABC<\/string>/);
    expect(options).toMatch(/<key>com\.ducatapp\.ducat\.widget<\/key>\s*<string>87654321-4321-4321-4321-CBA987654321<\/string>/);

    const workflow = read(".github/workflows/ios.yml");
    expect(workflow).toContain('node scripts/ios-release-signing.mjs "$PROFILE_UUID" "$TEAM_ID" "$RUNNER_TEMP/ExportOptions.plist" "$WIDGET_PROFILE_UUID"');
    expect(workflow).toContain("secrets.APPLE_WIDGET_PROVISIONING_PROFILE");
    expect(workflow).not.toContain("-allowProvisioningUpdates");
  });

  it("builds the native pull to refresh and the system app lock check", () => {
    expect(pbxproj).toContain("NativeRefreshPlugin.swift in Sources");
    expect(read("ios/App/App/MainViewController.swift")).toContain("registerPluginInstance(NativeRefreshPlugin())");
    expect(read("ios/App/App/BiometricAuthPlugin.swift")).toContain('"systemAppLock"');
  });

  it("translates the Home Screen quick actions and Siri App Shortcuts into every app language", () => {
    const titles = [...infoPlist.matchAll(/<key>UIApplicationShortcutItemTitle<\/key>\s*<string>([^<]+)<\/string>/g)].map((match) => match[1]);
    expect(titles).toEqual(["New Expense", "New Income"]);
    expect(pbxproj).toContain("InfoPlist.strings in Resources");
    expect(pbxproj).toContain("AppShortcuts.strings in Resources");
    expect(pbxproj).toMatch(/knownRegions = \([^)]*\bit,/);
    const allLanguages = ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "sv", "ro"];
    const shortcutKeys = [
      "Aggiungi una spesa in ${applicationName}",
      "Nuova spesa in ${applicationName}",
      "Aggiungi un’entrata in ${applicationName}",
      "Nuova entrata in ${applicationName}",
      "Quanto posso spendere oggi con ${applicationName}",
      "Quanto mi resta in ${applicationName}",
      "Apri ${section} in ${applicationName}",
      "Mostra ${section} in ${applicationName}",
    ];
    for (const language of allLanguages) {
      expect(pbxproj).toContain(`path = ${language}.lproj/InfoPlist.strings;`);
      expect(pbxproj).toContain(`path = ${language}.lproj/AppShortcuts.strings;`);
      const strings = read(`ios/App/App/${language}.lproj/InfoPlist.strings`);
      // The English title is the lookup key; every language must define it.
      for (const title of titles) expect(strings).toMatch(new RegExp(`^"${title}" = "[^"]+";$`, "m"));
      expect(strings).toMatch(/^"NSFaceIDUsageDescription" = "[^"]+";$/m);
      // "Save Image" in the share menu closes the app when this text is missing.
      expect(strings).toMatch(/^"NSPhotoLibraryAddUsageDescription" = "[^"]+";$/m);
      expect(strings).toMatch(/^"NSSpeechRecognitionUsageDescription" = "[^"]+";$/m);

      const shortcuts = read(`ios/App/App/${language}.lproj/AppShortcuts.strings`);
      for (const key of shortcutKeys) {
        const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const match = shortcuts.match(new RegExp(`^"${escaped}" = "([^"]+)";$`, "m"));
        expect(match, `${language} AppShortcuts key: ${key}`).toBeTruthy();
        expect(match[1]).toContain("${applicationName}");
        if (key.includes("${section}")) expect(match[1]).toContain("${section}");
      }
    }
    expect(read("ios/App/App/it.lproj/InfoPlist.strings")).toContain('"New Expense" = "Nuova uscita";');
    expect(plistValue("NSSpeechRecognitionUsageDescription")).toContain("when available");
  });

  it("localizes widget gallery preview copy across all 10 app languages", () => {
    const widget = read("ios/App/DucatWidget/DucatWidget.swift");
    for (const language of ["it", "en", "es", "fr", "de", "pt", "nl", "pl", "sv", "ro"]) {
      expect(widget).toContain(`"${language}":`);
    }
    expect(widget).toContain("static var previewLabels");
  });

  it("points Capacitor at the shared Xcode scheme and names the product Ducat", () => {
    expect(existsSync(join(root, `ios/App/App.xcodeproj/xcshareddata/xcschemes/${capacitor.ios.scheme}.xcscheme`))).toBe(true);
    expect(pbxproj.match(/PRODUCT_NAME = Ducat;/g)).toHaveLength(2);
    expect(infoPlist).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Ducat<\/string>/);
    expect(infoPlist).toContain("$(PRODUCT_MODULE_NAME).SceneDelegate");
  });

  it("wires Universal Links to the web domain", () => {
    const entitlementsPath = join(root, "ios/App/App/App.entitlements");
    expect(existsSync(entitlementsPath)).toBe(true);
    const entitlements = readFileSync(entitlementsPath, "utf8");
    expect(entitlements).toContain("com.apple.developer.associated-domains");
    expect(entitlements).toContain("applinks:");
    expect(pbxproj).toContain("CODE_SIGN_ENTITLEMENTS = App/App.entitlements;");
  });

  it("ships opaque 1024px Light, Dark and Tinted icons", () => {
    const contents = readJson("ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json");
    const files = ["AppIcon-512@2x.png", "AppIcon-dark-512@2x.png", "AppIcon-tinted-512@2x.png"];
    expect(contents.images.map((img) => img.filename)).toEqual(files);
    expect(contents.images[1].appearances).toEqual([{ appearance: "luminosity", value: "dark" }]);
    expect(contents.images[2].appearances).toEqual([{ appearance: "luminosity", value: "tinted" }]);
    for (const file of files) {
      const icon = readFileSync(join(root, "ios/App/App/Assets.xcassets/AppIcon.appiconset", file));
      // PNG IHDR: width at byte 16, height at 20, colour type at 25.
      expect(icon.readUInt32BE(16)).toBe(1024);
      expect(icon.readUInt32BE(20)).toBe(1024);
      // Colour type 6 carries alpha; the App Store rejects icons with alpha.
      expect(icon[25]).not.toBe(6);
    }
  });
});

describe("Mac App Store build", () => {
  const mas = readJson("src-tauri/tauri.mas.conf.json");

  it("builds only the .app bundle and no updater artifacts", () => {
    expect(mas.bundle.targets).toEqual(["app"]);
    expect(mas.bundle.createUpdaterArtifacts).toBe(false);
  });

  it("points at existing entitlements and Info.plist", () => {
    expect(existsSync(join(root, "src-tauri", mas.bundle.macOS.entitlements))).toBe(true);
    expect(existsSync(join(root, "src-tauri", mas.bundle.macOS.infoPlist))).toBe(true);
  });

  it("lets both macOS builds use voice dictation", () => {
    const config = readJson("src-tauri/tauri.conf.json");
    const infoPlist = read("src-tauri/Info.plist");
    for (const key of ["NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription"]) {
      expect(infoPlist).toMatch(new RegExp(`<key>${key}</key>\\s*<string>[^<]+</string>`));
    }
    for (const entitlements of [config.bundle.macOS.entitlements, mas.bundle.macOS.entitlements]) {
      expect(read(`src-tauri/${entitlements}`)).toContain("com.apple.security.device.audio-input");
    }
    for (const source of Object.values(config.bundle.macOS.files)) {
      expect(existsSync(join(root, "src-tauri", source))).toBe(true);
    }
  });

  it("enables the App Sandbox with only the permissions the app needs", () => {
    const entitlements = read("src-tauri/entitlements/AppStore.entitlements");
    for (const key of [
      "com.apple.security.app-sandbox",
      "com.apple.security.network.client",
      "com.apple.security.files.user-selected.read-write",
    ]) {
      expect(entitlements).toContain(key);
    }
    expect(entitlements).not.toContain("com.apple.security.network.server");
    expect(entitlements).not.toContain("com.apple.security.cs.disable-library-validation");
  });

  it("does not leave the updater endpoint, capability or crate active in MAS builds", () => {
    expect(mas.plugins.updater.endpoints).toEqual([]);
    expect(mas.app.security.capabilities).toEqual(["default", "desktop-capability"]);
    expect(read("src-tauri/capabilities/desktop.json")).not.toContain("updater:default");
    expect(read("src-tauri/capabilities/updater.json")).toContain("updater:default");
    expect(read("src-tauri/Cargo.toml")).toContain('default = ["updater"]');
    expect(read("src-tauri/Cargo.toml")).toContain('updater = ["dep:tauri-plugin-updater"]');
    expect(read("src-tauri/src/lib.rs")).toContain('feature = "updater"');
    expect(read("scripts/build-macos-appstore.mjs")).toContain("--no-default-features");
  });
});
