# Build the unsigned local viewer package

Use a disposable Ubuntu 24.04 amd64 runner or VM with `dpkg-deb` and the
official Node distribution pinned by [`.nvmrc`](../../.nvmrc). Keep its
adjacent `LICENSE` file: the build copies it with the executable. Work from
a clean checkout and use the lockfile to build the renderer and fetch the
pinned Electron distribution.

```sh
npm ci
npx --no-install install-electron
npm run build
npx --no-install tsc -p tsconfig.native-smoke.json
package_dir="$(mktemp -d)"
version=0.1.0-ci1
npm run build:viewer-deb -- "$package_dir" "$version" "$(git show -s --format=%ct HEAD)"
archive="$package_dir/nexus-local-viewer_${version}_amd64.deb"
dpkg-deb --info "$archive"
dpkg-deb --contents "$archive"
dpkg-deb --extract "$archive" "$package_dir/extracted"
```

The command refuses to replace an existing archive. It does not install
packages or set up services. The [Ubuntu CI check](../../.github/workflows/ci.yml)
compares two archives byte for byte from the same inputs, verifies the package
identity and Chromium sandbox metadata, then runs the extracted viewer with
an mpv protocol double and Xvfb. In that disposable runner only, it restores
the extracted Chromium helper's packaged `root:root` ownership and `4755`
mode before launching as the unprivileged user. Do not bypass the sandbox.

The packaged Node and supervisor resolve from `/opt/nexus/viewer/bin/node`
and `/opt/nexus/viewer/dist/native-smoke/tools/local-tv.mjs` after installation.
Use those paths when rendering the [rehearsal user service](graphical-viewer-vm.md)
for a future VM install; this package ships no active unit, library manifest,
media, or credentials. It still uses the same-user Core and viewer arrangement.

The package is unsigned and its dependency metadata is not an offline
dependency lock. Use the [offline container rehearsal](rehearse-offline-viewer.md)
to assemble and check the downloaded closure on a recorded Ubuntu base.
Before distribution, validate against the installed VM baseline, audit
licences and the SBOM, and prepare the exact
[release manifest](author-release-manifest.md) for offline signing. See
[ADR-0028](../adr/0028-amd64-viewer-package.md). The extraction check does
not satisfy the appliance install, graphical login, boot or recovery gates.
