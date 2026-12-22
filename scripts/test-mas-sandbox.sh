#!/usr/bin/env bash
# Plays the lesson test (scripts/lesson.cjs) inside the App Sandbox, the way the Mac App Store
# build runs: MAS Electron, the bundled git, build/entitlements.mas*.plist.
#   npm run test:mas
#
# The real store build is signed for distribution and won't start outside the store, so this
# packages the same app unsigned and signs it with your "Apple Development" certificate instead.
# Needs that certificate in the keychain; no provisioning profile.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d -t glassbox-mas-test)"
arch="$(uname -m | sed 's/x86_64/x64/')"
trap 'rm -rf "$out"' EXIT

identity="$(security find-identity -v -p codesigning | sed -n 's/.*) \([0-9A-F]\{40\}\) "Apple Development:.*/\1/p' | head -1)"
[ -n "$identity" ] || { echo "test:mas: no \"Apple Development\" certificate in the keychain" >&2; exit 1; }

cd "$root"
node scripts/fetch-mas-git.mjs
npx electron-vite build >/dev/null

# Packaging succeeds and only the distribution signing step fails, which is the step we replace.
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac mas "--$arch" --publish never \
  -c.mac.identity=null -c.mas.identity=null -c.mas.provisioningProfile=null -c.asar=false \
  -c.extraMetadata.main=scripts/lesson.cjs \
  '-c.files=out/**/*' -c.files=package.json -c.files=scripts/lesson.cjs '-c.files=test/sample/**' \
  "-c.directories.output=$out" >"$out/build.log" 2>&1 || true
app="$out/mas-$arch/Glassbox.app"
[ -d "$app" ] || { cat "$out/build.log"; echo "test:mas: packaging failed" >&2; exit 1; }

sign() { codesign --force --timestamp=none --sign "$identity" --entitlements "$1" "$2" 2>/dev/null; }
inherit="$root/build/entitlements.mas.inherit.plist"
# Inside out: every Mach-O file, then the bundles that hold them, then the app.
while IFS= read -r f; do
  file -b "$f" | grep -q Mach-O && sign "$inherit" "$f"
done < <(find "$app/Contents" -type f ! -path '*/Contents/MacOS/Glassbox')
for b in "$app"/Contents/Frameworks/*.framework "$app"/Contents/Frameworks/*.app; do
  sign "$inherit" "$b"
done
for b in "$app"/Contents/Library/LoginItems/*.app; do
  sign "$root/build/entitlements.mas.loginhelper.plist" "$b"
done
sign "$root/build/entitlements.mas.plist" "$app"
codesign --verify --deep --strict "$app"

"$app/Contents/MacOS/Glassbox"
