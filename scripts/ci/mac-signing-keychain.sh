#!/usr/bin/env bash
# Puts a base64 .p12 into a throwaway keychain that codesign and productbuild can use, on a CI
# runner. Writes CSC_KEYCHAIN=<path> to $GITHUB_ENV, which electron-builder signs from.
#   P12_BASE64=… P12_PASSWORD=… scripts/ci/mac-signing-keychain.sh
#   scripts/ci/mac-signing-keychain.sh --remove
#
# Why not electron-builder's own CSC_LINK: 25.1.8 creates its keychain with a random password,
# then calls `set-key-partition-list -k` with the .p12 password instead, and dies with
# "SecKeychainUnlock: The user name or passphrase you entered is not correct." It only uses a
# CSC_KEYCHAIN when CSC_LINK is absent, so leave CSC_LINK unset.
set -euo pipefail
KEYCHAIN="${RUNNER_TEMP:?run this on a CI runner}/glassbox-signing.keychain-db"

if [ "${1:-}" = "--remove" ]; then
  security delete-keychain "$KEYCHAIN" 2>/dev/null || true
  exit 0
fi

: "${P12_BASE64:?}" "${P12_PASSWORD:?}"
KEYCHAIN_PASSWORD=$(openssl rand -base64 24)
CERT="$RUNNER_TEMP/certificate.p12"
printf '%s' "$P12_BASE64" | openssl base64 -d -A > "$CERT"

security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 21600 "$KEYCHAIN"
security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
# One .p12 may hold several identities — the App Store build needs two (app + installer).
security import "$CERT" -k "$KEYCHAIN" -P "$P12_PASSWORD" \
  -T /usr/bin/codesign -T /usr/bin/productbuild -T /usr/bin/productsign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s \
  -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN" > /dev/null
rm -f "$CERT"

# codesign only looks in the search list, and every existing entry has to go back as its own
# argument — collapsed into one string they are all lost, including the login keychain.
EXISTING=()
while IFS= read -r line; do
  line=$(printf '%s' "$line" | sed -e 's/^[[:space:]]*"//' -e 's/"$//')
  if [ -n "$line" ]; then EXISTING+=("$line"); fi
done < <(security list-keychains -d user)
security list-keychains -d user -s "$KEYCHAIN" ${EXISTING[@]+"${EXISTING[@]}"}

echo "Identities in the signing keychain:"
security find-identity -v "$KEYCHAIN"
echo "CSC_KEYCHAIN=$KEYCHAIN" >> "$GITHUB_ENV"
