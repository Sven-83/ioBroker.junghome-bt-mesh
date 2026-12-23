![Logo](admin/junghome-bt-mesh.png)

# ioBroker.junghome-bt-mesh

**Tests:** ![Test and Release](https://github.com/Sven-83/ioBroker.junghome-bt-mesh/workflows/Test%20and%20Release/badge.svg)

## JUNG HOME room thermostats for ioBroker

Reads and controls JUNG HOME Bluetooth room thermostats directly over **Bluetooth Mesh**, without the JUNG HOME gateway.
The adapter reaches the mesh through an **ESPHome Bluetooth proxy** (ESP32 with `bluetooth_proxy: active: true`) in the LAN
and talks to any thermostat that acts as mesh proxy node; the thermostats relay to each other.

Status: early version, tested with one room thermostat (JUNG HOME app 2.3.0, export version 1.1).

### What it does

- Setpoint (5–30 °C in 0.5 °C steps) read and write, confirmed by the thermostat; changes at the wall display arrive within a second (push)
- Room temperature measured by the thermostat (polled, default every 5 minutes)
- Heating output (valve open) and operating mode
- **Boost** with own duration (default 60 min, the device boost lasts only 5 min): raises the setpoint and restores the previous value afterwards, also across adapter restarts. A manual setpoint change ends the boost without restore.
- **Vacation setback**: all thermostats go to a low setpoint (default 17 °C) and come back to their previous setpoints a while before the return (default 24 h, underfloor heating is slow). A room changed by hand during the vacation counts as intended: it leaves the setback and a Telegram message names the room, with a button to bring it back into the setback. The setback can also be switched by Telegram commands.
- **Lead sensor** per thermostat: any temperature state (e.g. a Zigbee sensor) can replace the thermostat's value for display and colour. The thermostat still regulates with its own sensor.
- Colour per room (blue = cold, neutral, orange = warm) for floor plans

### Requirements

- js-controller >= 6.0.11, admin >= 7.6.20, Node.js >= 22
- An ESPHome Bluetooth proxy with **active** connections in range of at least one mains powered JUNG HOME device; Ethernet proxies work best
- The JUNG HOME project export (`JungHome.json`): JUNG HOME app → Project → Project handover

### Configuration

| Field | Meaning |
|---|---|
| JUNG HOME project export | Complete content of `JungHome.json`. It holds **all keys of your mesh** and is stored encrypted. |
| Own mesh address | Unicast address of the adapter, outside the range of the app (default `0D01`). Use a different address for every instance or tool. |
| Proxy 1 / Proxy 2 | Host or IP of the ESPHome proxies; proxy 2 is used when proxy 1 fails. |
| API encryption key | `api: encryption: key` of the proxy (base64), empty without encryption. |
| Poll interval | Fallback polling in minutes. |
| Boost duration / setpoint | Duration in minutes and setpoint during a boost. |
| Vacation setpoint | Setpoint during the vacation setback (default 17 °C). |
| Pre-heating before the return | Hours before `vacation.returnAt` when the previous setpoints come back (default 24). |
| Messages | Telegram instance and receivers (empty = all users) for the message about a room changed by hand during the vacation. |
| Vacation commands from Telegram | On by default. Switch off when a script controls the vacation and answers `Urlaub …` itself; the button **Back to the vacation setback** keeps working. |

### States (per thermostat, `thermostats.<address>`)

| State | Type | Write | Meaning |
|---|---|---|---|
| `setpoint` | number °C | yes | Setpoint, confirmed by the device |
| `temperature` | number °C | no | Lead sensor if set, else thermostat |
| `thermostatTemperature` | number °C | no | Value measured by the thermostat |
| `heating` | boolean | no | Heating output active |
| `mode` | number | no | JUNG operating mode (1 = comfort) |
| `boost` | boolean | yes | Start / stop the boost |
| `boostUntil` | timestamp | no | End of the running boost |
| `vacation` | boolean | yes | Room is in the vacation setback; `true` brings it back (after a change by hand), `false` takes it out and restores its setpoint |
| `leadSensor` | string | yes | Object ID of a temperature state, empty = thermostat |
| `color` | string | no | `#rrggbb` for the floor plan |
| `lastSeen` | timestamp | no | Last message from the thermostat |

### Vacation setback (`vacation`)

| State | Type | Write | Meaning |
|---|---|---|---|
| `active` | boolean | yes | Start / stop the vacation setback |
| `returnAt` | timestamp | yes | Return; also accepts `YYYY-MM-DD`, `DD.MM.YYYY` (00:00 local time) or an ISO date/time. `0` = until switched off. Set it before switching on; can be changed while running. |
| `preheatFrom` | timestamp | no | When the previous setpoints come back |
| `rooms` | number | no | Thermostats that are still lowered |

#### Telegram

With messages switched on, the adapter also reads commands sent to the bot (only from users the telegram instance knows):

| Message | Effect |
|---|---|
| `Urlaub` | Start without return date |
| `Urlaub bis 24.12.` / `Urlaub bis 24.12. 18:00` / `Urlaub bis 24.12.2026` | Start with return (or change the return while running) |
| `Urlaub aus` | End now, previous setpoints come back |
| `Urlaub Status` / `Urlaub?` | Current state |

Dates are read the way people type them: `24.12`, `24.12.26`, `24.12. 18.30`, `18 Uhr` (today, tomorrow when already past), `morgen`, `übermorgen`, weekdays (`Sonntag 18 Uhr`, `Fr`). A date without time means 00:00.
English works too (`vacation`, `vacation until 24.12.`, `vacation until tomorrow`, `vacation off`, `vacation status`).
The message about a room changed by hand carries a button **Back to the vacation setback**: the room goes back to the vacation setpoint and at the end returns to its setpoint from before the vacation.

Rooms already at or below the vacation setpoint stay as they are. A running boost ends when the setback starts; a boost started during the vacation returns to the vacation setpoint.

`info.connection` is `true` while the mesh connection through a proxy is up; `info.proxy` and `info.rssi` show which proxy is used.

### Security

- The export contains the network, application and device keys. It is only stored in `encryptedNative` and never logged.
- Sequence numbers are reserved in blocks and persisted, so a restart never reuses a number (the mesh would drop such messages as replays).
- The adapter never provisions or reconfigures devices. It only sends Generic Level Set to the setpoint element and Get messages.
- Use API encryption on the ESPHome proxy.

### Credits

Protocol knowledge builds on [junghome-bt-mesh / jhmesh](https://github.com/ernetas/junghome-bt-mesh) (MIT) and the Bluetooth Mesh Protocol specification.
JUNG and JUNG HOME are trademarks of ALBRECHT JUNG GMBH & CO. KG; this project is not affiliated with JUNG.

## Changelog

<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**

- (Sven-83) vacation setback with pre-heating before the return and a Telegram message when a room is changed by hand during the vacation
- (Sven-83) Telegram commands for the vacation setback and a button to bring a room back into it; `vacation` state per thermostat
- (Sven-83) dates in Telegram commands: without dots or year, short year, time alone, tomorrow, weekdays
- (Sven-83) setting to leave the vacation commands from Telegram to a script
- (Sven-83) shutdown no longer waits for timers the adapter refuses while stopping

### 0.0.1 (2026-11-15)

- (Sven-83) initial release

## License

MIT License

Copyright (c) 2026 Sven-83 <276080681+Sven-83@users.noreply.github.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
