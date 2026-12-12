#!/usr/bin/env node
/**
 * Switches the iOS release build to manual App Store signing, for CI.
 *
 * The Xcode project uses automatic signing, which suits local development.
 * On a CI runner, automatic signing finds no development certificate in the
 * fresh keychain and creates a new one on every run, until Apple's
 * certificate limit is reached and archiving fails. CI already installs the
 * Apple Distribution certificate and the App Store profile, so the archive is
 * signed with those instead.
 *
 * Only the Release configurations of the app and of its widget extension
 * change, each with its own profile (passing a profile on the xcodebuild
 * command line would also apply it to the Swift packages, which cannot take
 * one). The export options are written next to them.
 *
 * Usage: node scripts/ios-release-signing.mjs <app-profile-uuid> <team-id> <export-options-out> <widget-profile-uuid>
 */

import { readFileSync, writeFileSync } from "node:fs";

const PROJECT = "ios/App/App.xcodeproj/project.pbxproj";
const EXPORT_OPTIONS = "ios/ExportOptions.plist";
const BUNDLE_ID = "com.ducatapp.ducat";
export const WIDGET_BUNDLE_ID = `${BUNDLE_ID}.widget`;
const IDENTITY = "Apple Distribution";

/**
 * Returns the project with the Release configuration of each target in
 * `profiles` (bundle id → profile UUID) signed manually.
 */
export function signReleaseManually(project, profiles) {
  const block = /(\/\* Release \*\/ = \{\s*isa = XCBuildConfiguration;\s*buildSettings = \{)([\s\S]*?)(\};\s*name = Release;)/g;
  const signed = new Set();
  const next = project.replace(block, (match, head, settings, tail) => {
    const bundleId = /PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/.exec(settings)?.[1];
    const profileUuid = bundleId && profiles[bundleId];
    if (!profileUuid) return match;
    if (signed.has(bundleId)) throw new Error(`More than one Release configuration for ${bundleId}`);
    signed.add(bundleId);
    const manual = settings
      .replace(/CODE_SIGN_STYLE = Automatic;/, "CODE_SIGN_STYLE = Manual;")
      .replace(/\n(\t+)CODE_SIGN_STYLE = Manual;/, (line, indent) => [
        line,
        `\n${indent}CODE_SIGN_IDENTITY = "${IDENTITY}";`,
        `\n${indent}"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "${IDENTITY}";`,
        `\n${indent}PROVISIONING_PROFILE_SPECIFIER = "${profileUuid}";`,
      ].join(""));
    return head + manual + tail;
  });
  for (const [bundleId, profileUuid] of Object.entries(profiles)) {
    if (!signed.has(bundleId)) throw new Error(`Could not find the Release configuration of ${bundleId} to sign`);
    if (!next.includes(`PROVISIONING_PROFILE_SPECIFIER = "${profileUuid}";`)) throw new Error(`Could not sign ${bundleId}`);
  }
  return next;
}

/** Returns the export options for a manually signed App Store export. */
export function manualExportOptions(options, profiles, teamId) {
  const profileEntries = Object.entries(profiles)
    .map(([bundleId, profileUuid]) => `\t\t<key>${bundleId}</key>\n\t\t<string>${profileUuid}</string>`)
    .join("\n");
  const entries = [
    "\t<key>signingStyle</key>\n\t<string>manual</string>",
    `\t<key>signingCertificate</key>\n\t<string>${IDENTITY}</string>`,
    `\t<key>teamID</key>\n\t<string>${teamId}</string>`,
    `\t<key>provisioningProfiles</key>\n\t<dict>\n${profileEntries}\n\t</dict>`,
  ].join("\n");
  const withoutStyle = options.replace(/\t<key>signingStyle<\/key>\s*<string>[^<]*<\/string>\n/, "");
  return withoutStyle.replace(/<\/dict>\s*<\/plist>\s*$/, `${entries}\n</dict>\n</plist>\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [profileUuid, teamId, exportOut, widgetProfileUuid] = process.argv.slice(2);
  const isUuid = (value) => /^[0-9A-Fa-f-]{36}$/.test(value ?? "");
  if (!isUuid(profileUuid) || !isUuid(widgetProfileUuid) || !teamId || !exportOut) {
    console.error("Usage: node scripts/ios-release-signing.mjs <app-profile-uuid> <team-id> <export-options-out> <widget-profile-uuid>");
    process.exit(1);
  }
  const profiles = { [BUNDLE_ID]: profileUuid, [WIDGET_BUNDLE_ID]: widgetProfileUuid };
  writeFileSync(PROJECT, signReleaseManually(readFileSync(PROJECT, "utf8"), profiles));
  writeFileSync(exportOut, manualExportOptions(readFileSync(EXPORT_OPTIONS, "utf8"), profiles, teamId));
  console.log("Release signing: manual, App Store profiles", profileUuid, widgetProfileUuid);
}
