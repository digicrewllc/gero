# Changelog

## 2.0.0 — 2026-12-07

First tagged release. It brings the 2017 agent up to current Node.js, adds GPIO support for every Raspberry Pi (including the Pi 5), and makes the default setup much safer. **Several changes break existing installs: read [Upgrading from 1.x](#upgrading-from-1x) before you pull.**

### Upgrading from 1.x

Do these in order on each device.

1. **Back up your config.** `config.json` and `config.all.json` are no longer tracked by git, so `git pull` deletes them (or refuses to pull, because the agent rewrites them at each start).
   ```bash
   cp /opt/geroix/gero/config.json ~/gero-config.json.backup
   ```
2. **Install Node.js 22 or later.** On a Raspberry Pi, also install the build dependencies for the GPIO and Bluetooth modules:
   ```bash
   sudo apt install build-essential libgpiod-dev libbluetooth-dev libudev-dev
   ```
3. **Update the code and dependencies.**
   ```bash
   cd /opt/geroix/gero
   git pull
   npm ci --omit=dev
   ```
4. **Put the config where the agent now looks for it.**
   - **systemd** (recommended): config lives in `/var/lib/gero`, and the service runs as an unprivileged user.
     ```bash
     sudo install -d -m 700 /var/lib/gero
     sudo install -m 600 ~/gero-config.json.backup /var/lib/gero/config.json
     sudo cp gero.service /etc/systemd/system/
     sudo systemctl daemon-reload
     sudo systemctl restart gero
     ```
   - **Manual start** (`node index.js`) or the **SysV script**: put `config.json` back in the code directory. Nothing else changes.
5. **Review the new settings in `config.json`:**
   - `allowSystemCommands`: **required if you use the SystemCommand app.** It is now refused unless this is `true` (any command) or an array of the exact commands to allow.
   - `bluetoothEnabled`: set to `false` if the device doesn't need BLE. Under the new systemd unit, BLE also needs the capability lines in `gero.service` uncommented.
   - `gpioReservedPins`: BCM numbers of pins the agent must never claim (for example, pins used by a HAT).
   - `gpioNumbering`: leave it unset. The default, `wiringpi`, matches pin numbers in existing Geroix configurations.
6. **Rotate the device's gero key** in the Geroix portal if your key was ever committed to this repository. Earlier versions tracked `config.json`, and a key remains in the public git history.

### Breaking changes

- `config.json` and `config.all.json` are git-ignored; start from `config.example.json`.
- Node.js 22 or later is required.
- `SystemCommand` is refused unless `allowSystemCommands` is set.
- `gero.service` runs the agent as a systemd `DynamicUser` (with the `gpio` group) in a sandbox, with config in `/var/lib/gero`. Logs now go to the journal (`journalctl -u gero`).
- Raspberry Pi GPIO uses libgpiod (via `opengpio`). The `wiring-pi` backend is removed; it doesn't build on current Node.js and can't drive the Pi 5.
- BLE packages are now `@abandonware/bleno` and `@abandonware/noble`.

### Added

- Raspberry Pi GPIO backend on libgpiod 2.x: every model including the Pi 5, no root needed. wiringPi pin numbers are translated to BCM, so existing configurations keep working.
- Settings: `gpioReservedPins`, `gpioNumbering`, `gpioChip`, `bluetoothEnabled`, `allowSystemCommands`.
- `GERO_CONFIG_DIR` environment variable for the config location (defaults to the code directory).
- `package.json`, lockfile, ESLint, unit tests (`npm test`), GitHub Actions CI, and Dependabot.

### Fixed

- Reconfiguring an existing GPIO failed, so the pin was silently skipped.
- Pins couldn't be reconfigured (device busy) because they weren't released.
- The board wasn't detected as a Raspberry Pi on current Raspberry Pi OS, so GPIO did nothing.
- The RGB light's state was never reported.
- BLE shift-register commands used an undefined command code.
- Shift-register text mode sent zeros instead of the characters; invalid hex input is now rejected.
- The light meter always returned 0.
- Server-pushed config changes overwrote `config.json`, dropping local-only settings.
- The systemd unit couldn't keep the agent running; the SysV `restart` didn't stop the old process.
- Several undefined variables in the HTTP and network code.
- Server messages could inject fake lines into the log.

### Changed

- WebSocket client is now `ws` (was `websocket`). After a dropped connection the agent reconnects within `configRequestRetryInMillis` (at least 10 s) instead of up to 60 s.
- `bleno` and `noble` replace the unmaintained originals; the native `sleep` module is replaced by a built-in helper.

### Known issues

- Dependabot reports `tar` advisories that are fixed only in `tar` 8. `tar` is used only by build tools of the optional BLE packages during `npm install`, and those always compile from source, so no archive is extracted. They will clear when `node-gyp` and `node-pre-gyp` move to `tar` 8.
- BLE has not been tested on hardware with this release.
- `mraa` (Intel Edison GPIO) fails to build on the Raspberry Pi; it is optional and the install still succeeds.
