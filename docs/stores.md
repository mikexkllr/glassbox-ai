# Shipping to the app stores

GitHub Releases stay the main channel: every push to `main` builds and publishes
one (`release.yml`, signing in [signing.md](signing.md)). The stores get a release
only when you hand one over:

**Actions → Stores → Run workflow** (`.github/workflows/stores.yml`)

- **version** — the release to ship, e.g. `0.1.42`. Empty means the latest.
- one checkbox per store.

The workflow builds from that release's tag, with its version, so a store gets
exactly the code the GitHub release has. Each store is one job; adding a store
means adding a job (see [Adding a store](#adding-a-store)).

| Store | Job | What it does | Then you |
|---|---|---|---|
| Mac App Store | `mac-app-store` | builds the sandboxed app, signs it, uploads the `.pkg` to App Store Connect | pick the build in App Store Connect and submit it for review |

---

## Mac App Store

### What is different in the store build

The store only takes apps that run in the **App Sandbox**. Glassbox has to read
any git repository on the disk, and Apple rates slot machines as gambling, so five things change, all switched on by
`process.mas` (true only in Electron's Mac App Store build):

| | `.dmg` build | App Store build |
|---|---|---|
| git | whatever `git` is on the PATH | its own git in `Resources/git` — the sandbox refuses to start `/usr/bin/git` ([src/main/git/binary.ts](../src/main/git/binary.ts), fetched by [scripts/fetch-mas-git.mjs](../scripts/fetch-mas-git.mjs)) |
| repositories | any folder | the folder picked in the open dialog; a security-scoped bookmark reopens it for a saved course after a restart ([src/main/store/bookmarks.ts](../src/main/store/bookmarks.ts)) |
| updates | electron-updater from GitHub Releases | the App Store ([src/main/updater.ts](../src/main/updater.ts) stays off) |
| arcade | with the slot machine | without it, and without slot machine wording ([src/renderer/lib/build.ts](../src/renderer/lib/build.ts)) |
| entitlements | [entitlements.mac.plist](../build/entitlements.mac.plist), hardened runtime | [entitlements.mas.plist](../build/entitlements.mas.plist) (app), [.inherit](../build/entitlements.mas.inherit.plist) (helpers, git), [.loginhelper](../build/entitlements.mas.loginhelper.plist) |

Known limits of the sandbox:

- **`git fetch` from private remotes fails.** The sandbox hides `~/.ssh` and the
  keychain's git credentials, so only public https remotes refresh. The app
  falls back to the local refs and says the fetch failed.
- **Your `~/.gitconfig` is not read** — the sandbox gives the app its own home
  folder. Nothing Glassbox runs depends on it.
- **Pick the repository's top folder.** A subfolder grants access to that
  subfolder only, and git can't reach the `.git` above it.

`npm run test:mas` plays the whole lesson test inside the sandbox, with the
bundled git, signed with your *Apple Development* certificate (no profile
needed). Run it after touching anything above. `npm run dist:mas` builds the
real store package locally (`dist/mas-universal/*.pkg`), if both certificates are
in the keychain and the profile is at `build/embedded.provisionprofile`.

### One-time setup

The Apple side exists since December 2026: certificate, App ID, profile
*Glassbox Mac App Store*, app record *Glassbox – Learn AI Code* (plain "Glassbox"
was taken) and API key *Glassbox CI*. The certificates and the profile run out in
November and December 2027; these are the steps to redo them.

At Apple (developer.apple.com and App Store Connect):

1. **Mac Installer Distribution certificate** — signs the `.pkg`. Certificates →
   + → *Mac Installer Distribution*, from a CSR made in Keychain Access
   (Certificate Assistant → Request a Certificate from a Certificate Authority →
   saved to disk). It lands in the keychain as *3rd Party Mac Developer
   Installer*. The *Apple Distribution* certificate that signs the app already
   exists.
2. **App ID** — Identifiers → + → App IDs → App, platform macOS, explicit bundle
   ID `ai.glassbox.app`. No capabilities: the app group in the entitlements is
   prefixed with the team ID, which macOS allows without one.
3. **Provisioning profile** — Profiles → + → *Mac App Store Connect*, App ID
   `ai.glassbox.app`, the Apple Distribution certificate. Download it.
4. **The app** — App Store Connect → Apps → + → New App, platform macOS, bundle
   ID `ai.glassbox.app`, SKU e.g. `glassbox`.
5. **API key for the upload** — App Store Connect → Users and Access →
   Integrations → Team Keys → +, name `Glassbox CI`, access *App Manager*.
   Download the `.p8` (only possible once) and note the key ID and the issuer ID
   shown above the list.

Then the repository secrets (Settings → Secrets and variables → Actions):

| Secret | What goes in |
|---|---|
| `MAS_CSC_LINK` | one `.p12` holding **both** *Apple Distribution* and *3rd Party Mac Developer Installer* (select both in Keychain Access → Export 2 items), base64: `base64 -i mas.p12 \| pbcopy` |
| `MAS_CSC_KEY_PASSWORD` | the password you gave that `.p12` |
| `MAS_PROVISIONING_PROFILE` | the profile, base64: `base64 -i Glassbox.provisionprofile \| pbcopy` |
| `ASC_API_KEY_ID` | the key ID, e.g. `AB12CD34EF` |
| `ASC_API_ISSUER_ID` | the issuer ID (a UUID) |
| `ASC_API_KEY` | the whole `.p8` file, as text |

The job checks all six before it builds and names the missing ones.

### Each release

1. Run **Stores** with *Mac App Store* ticked. The job uploads the build; Apple
   processes it for a few minutes up to an hour (an e-mail says when).
2. App Store Connect → Glassbox → TestFlight: install it from TestFlight on your
   Mac to try the real, distribution-signed app. It is the only way to run it
   before it is live.
3. App Store → the new version → set its version number to the release's (e.g.
   `0.1.42`; Apple starts a new app at `1.0`, and a build only shows up under its
   own number) → pick the build → *Submit for Review*.

The first submission also needs the following in App Store Connect; the texts and
screenshots are in [store/listing.md](store/listing.md): a privacy policy URL,
screenshots (16:10, at least 1280×800), a description, the category (Developer
Tools), and the privacy answers — crash reports go to Sentry when the reader
allows it, and code goes to the model provider the reader configured.
**Availability:** leave out China mainland — AI-generated content there needs a
government filing Glassbox doesn't have.

### When it goes wrong

- **Crash at launch, `bootstrap_check_in … MachPortRendezvousServer: Permission
  denied`** — the app group in `entitlements.mas.plist` and `ElectronTeamID` in
  `build.mac.extendInfo` must both be the team ID that signed the app.
- **`xcrun: error: cannot be used within an App Sandbox`** — something ran
  `/usr/bin/git` instead of `gitFor()` from `src/main/git/binary.ts`.
- **"cannot find valid 3rd Party Mac Developer Installer identity"** — the
  `.p12` in `MAS_CSC_LINK` holds only the app certificate. Export both together.
- **Upload refused: version already used** — App Store Connect never takes a
  version twice. Ship a newer release.
- **A saved course can't read its repository** — it was saved before the
  bookmark existed, or the folder moved. Opening the folder again in the dialog
  stores a fresh bookmark.

---

## Adding a store

One job in `stores.yml`, behind its own `workflow_dispatch` checkbox, `needs:
release`, checking out `needs.release.outputs.tag`. Its secrets checked first,
its own section here. Where things would likely go:

- **Microsoft Store** — electron-builder's `appx` target builds an MSIX; the
  Store signs it itself, so no certificate. The upload goes through Partner
  Center's submission API (an Entra app registration as the credential).
- **Homebrew** — a cask (macOS) pointing at the GitHub release's `.dmg`. No
  build: the job bumps version and sha256 in a tap repository (`homebrew-tap`)
  with a commit, which needs a token that can push there.
- **Linux** — Homebrew on Linux has no casks for GUI apps; the usual homes are
  **Flathub** (a manifest in a Flathub repository, updated by pull request),
  **Snap Store** (electron-builder's `snap` target + `snapcraft upload`) and the
  **AUR** (a `PKGBUILD` pushed over git). Flathub and the AUR are git-only, like
  Homebrew.
