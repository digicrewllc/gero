# gero

**Gero** is the edge-device Node.js agent for the [Geroix](https://iot.geroix.com) IoT platform. It runs on embedded Linux boards (Raspberry Pi, Arduino Edison, Fedora-based SBCs) and connects them to the Geroix cloud over a persistent WebSocket, allowing remote monitoring and control of GPIO pins and application peripherals.

> **Upgrading from 1.x?** Version 2.0.0 has breaking changes. Read the upgrade steps in [CHANGELOG.md](CHANGELOG.md#upgrading-from-1x) before you pull.

---

## Features

- **WebSocket communication** — maintains a reconnecting WebSocket connection to `wss://iot.geroix.com/gero.ashx` and handles keep-alive, configuration requests, and command dispatch.
- **GPIO management** — supports LEDs, buttons, PWM outputs, digital/analog inputs, and on/off switches across Raspberry Pi (libgpiod, every model including the Pi 5), Arduino Edison, and generic Linux targets.
- **Built-in applications** — ready-to-use peripherals including:
  - RGB colour picker (via BlueGiga BLE)
  - Thermometer (Dallas 1-Wire DS18B20)
  - Light meter
  - Shift register (74HC595) driver
  - Morse-code output on any LED/GPIO
  - EEG detector (local HTTP server)
  - System command execution
- **Bluetooth / BLE** — optional Bleno-based BLE service that advertises the device to the Geroix mobile app.
- **Auto-start** — ships with a systemd unit file (`gero.service`) and a SysV init script (`gero-init-pi`) for boot-time launch.

---

## Requirements

- Node.js 22 or later (see `.nvmrc`)
- Linux-based OS (Raspberry Pi OS, Raspbian, Fedora, or Intel Edison)
- Hardware packages are installed as optional dependencies, so `npm install` keeps going if one fails to build on your board:
  - `opengpio`: Raspberry Pi GPIO through libgpiod 2.x (all models, including the Pi 5)
  - `@abandonware/bleno` and `@abandonware/noble`: BLE (maintained forks of `bleno`/`noble`)
  - `mraa`: Intel Edison GPIO

### Raspberry Pi setup

Tested on a Raspberry Pi 5 running Raspberry Pi OS (Debian 13 "trixie") with Node 24.

```bash
sudo apt install build-essential libgpiod-dev libbluetooth-dev libudev-dev
```

### Sharing the Pi with other GPIO software

The agent claims GPIO lines exclusively, and so do libraries such as `lgpio`/`gpiozero`. If another program uses some pins, list them in `gpioReservedPins` so a server configuration can never take them. For example, for a SunFounder PiDog on a Robot HAT:

```json
"gpioReservedPins": [2, 3, 4, 5, 12, 13, 16, 17, 18, 19, 20, 21, 22, 25, 26, 27]
```

A reserved pin in the server configuration is skipped and logged; the other pins are configured normally.

The GPIO backend needs only membership in the `gpio` group, not root. The BLE service (bleno) needs raw HCI access (`CAP_NET_RAW`); the systemd unit leaves it out unless you enable it (see below).

---

## Installation

```bash
# Clone the repository to the recommended path
git clone https://github.com/digicrewllc/gero.git /opt/geroix/gero
cd /opt/geroix/gero
npm install
```

### Configure

Copy the example config and add your device settings:

```bash
cp config.example.json config.json
```

The agent reads and writes its config files in the directory named by the `GERO_CONFIG_DIR` environment variable, or in its own directory when that is not set. The systemd unit uses `/var/lib/gero` (see below). `config.json` and the generated `config.all.json` are git-ignored because they hold the device's gero key.

```json
{
  "mainServerUrl": "wss://iot.geroix.com/gero.ashx",
  "gerokey": "<your-gero-key>",
  "localWebServerListeningPort": 8000,
  "configRequestRetryInMillis": 2000
}
```

| Key | Description |
|---|---|
| `mainServerUrl` | WebSocket URL of the Geroix cloud server |
| `gerokey` | Device API key from the Geroix portal |
| `localWebServerListeningPort` | Port for the local HTTP server (EEG detector, etc.) |
| `configRequestRetryInMillis` | Retry interval (ms) for configuration requests |
| `gpioNumbering` | Optional. `wiringpi` (default, matches configurations made for the old wiring-pi backend) or `bcm` |
| `gpioChip` | Optional. GPIO chip number. Detected automatically from the line named `GPIO17`; falls back to `0` |
| `gpioReservedPins` | Optional. BCM GPIO numbers the agent must never claim, such as pins used by a HAT or other software. Always BCM, whatever `gpioNumbering` is |
| `bluetoothEnabled` | Optional, default `true`. Set to `false` to skip the BLE service and BlueGiga RGB control entirely |
| `allowSystemCommands` | Optional, default off. `true` lets the server run any shell command; an array allows only those exact command strings. See [Security note](#security-note) |

---

## Running

### Manual

```bash
npm start
```

### Development

```bash
npm install          # add --omit=optional on machines without GPIO/BLE hardware
npm run lint
npm test
```

### Auto-start with systemd (Raspberry Pi / Fedora)

The unit runs the agent as an unprivileged user that systemd creates (`DynamicUser`), with access to GPIO through the `gpio` group, inside a sandbox: the code directory is read-only and config lives in `/var/lib/gero`.

```bash
sudo install -d -m 700 /var/lib/gero
sudo install -m 600 config.example.json /var/lib/gero/config.json   # then add your gero key
sudo cp gero.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gero
journalctl -u gero -f   # follow the logs
```

On Debian 13 and later, files in `/var/lib/gero` show as owned by `nobody` outside the service; systemd maps them to the service's user while it runs.

**Upgrading an install that ran as root:** move the config out of the code directory before restarting, e.g. `sudo install -d -m 700 /var/lib/gero && sudo mv /opt/geroix/gero/config.json /var/lib/gero/`, then copy the new `gero.service` and run `sudo systemctl daemon-reload`.

**Bluetooth:** with `"bluetoothEnabled": true`, edit the unit as described in its comments to grant `CAP_NET_RAW`/`CAP_NET_ADMIN` and allow `AF_BLUETOOTH` sockets.

### Auto-start with SysV init (older Raspbian)

```bash
sudo cp gero-init-pi /etc/init.d/gero
sudo chmod +x /etc/init.d/gero
sudo update-rc.d gero defaults
sudo /etc/init.d/gero start
```

---

## Project Structure

| File | Purpose |
|---|---|
| `index.js` | Entry point — loads config, detects OS/hardware, initialises WebSocket and BLE |
| `gero.js` | Core device object — GPIO registry, app runner, state reporting |
| `gpio.js` | GPIO abstraction — wraps vendor-specific drivers |
| `gpio-libgpiod.js` | Raspberry Pi GPIO driver (libgpiod via opengpio) |
| `gpio-arduino.js` | Arduino Edison GPIO driver |
| `gpio-linux.js` | No-op GPIO driver for platforms without supported GPIO |
| `wscomm.js` | WebSocket connection manager (reconnect, keep-alive, command routing) |
| `policy.js` | Local security policy (`bluetoothEnabled`, `allowSystemCommands`) |
| `shift595.js` | Byte encoding for the 74HC595 shift-register app |
| `httpcomm.js` | Local HTTP server for sensor data ingestion |
| `bleno-gero.js` | BLE advertisement / GATT service via Bleno |
| `bluegiga.js` | BlueGiga BLE serial driver (RGB light control) |
| `iot.js` | IoT message envelope helpers |
| `constants.js` | Command codes and application IDs |
| `skky.js` | General-purpose utilities |
| `config.example.json` | Template for `config.json` |
| `config.json` | Safe-mode configuration (read on startup; git-ignored) |
| `config.all.json` | Full runtime configuration (written by the agent; git-ignored) |
| `test/` | Unit tests (`node --test`) |
| `gero.service` | systemd unit file |
| `gero-init-pi` | SysV init script |
| `start.sh` | Startup helper for the SysV script (sets `NODE_PATH`, delays 30 s, runs `node index.js`) |

---

## Security note

The `SystemCommand` application (`APPID_SystemCommand`) runs a shell command sent by the Geroix server. It is **refused unless `allowSystemCommands` is set**: `true` allows any command, an array allows only those exact strings. Allowed commands run with the agent's privileges, which under the systemd unit is an unprivileged, sandboxed user. Only point `mainServerUrl` at a server you trust.

---

## License

See [LICENSE](LICENSE).
