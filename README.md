# LED Remote

A small panel for rooted LG webOS TVs that controls the LEDs behind your TV. It opens over whatever is playing
and talks to [HyperHDR](https://github.com/awawa-dev/HyperHDR) running on the TV.

| Brightness | Details |
|---|---|
| ![Brightness bar](docs/bar.png) | ![Details with LED preview](docs/details.png) |

- Change the brightness and switch the LEDs on or off, with the keys or the pointer of the Magic Remote
- Remembers the brightness and whether the LEDs are off when HyperHDR or the TV restarts
- Details view with a live preview of all LEDs, frame rates from capture to LEDs, current draw and picture format
- The details can be pinned, so you can watch them while using the TV
- English and German, following the language of the TV

## Requirements

- A rooted LG TV with [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)
- HyperHDR 22 running **on the TV** (a HyperHDR on another device is not supported)
- Optional: PicCap for capturing and WLED as LED controller; their rows are hidden if they are missing

Built for and tested on a single TV: an LG G4 (OLED55G48LW) with webOS 11.2, HyperHDR 22.0.0, PicCap and WLED 16.
Other models and versions may work, but nobody has tried them yet. Reports are welcome.

## Installation

1. Download the `.ipk` file from the [latest release](https://github.com/SKrissel/webos-led-remote/releases/latest).
2. Install it with your usual tool for homebrew apps, for example webOS Dev Manager.
3. Start the app once.

On its first start the app asks Homebrew Channel to run `boot/setup.sh` as root. It adds a small service to the
autostart that remembers the brightness. Without root everything else still works.

### Opening it with a key

With [LG Input Hook](https://github.com/Simon34545/lginputhook) a key on the remote can launch the app. Choose the
action "Launch" with the app ID `de.skrworks.ledremote`. The Disney+ key, for example, has the ID 1042:

```json
"1042": {"action": "launch", "id": "de.skrworks.ledremote"}
```

## Usage

| Input | Effect |
|---|---|
| Up / Down | Brightness in steps of 5 % |
| OK | LEDs on or off; they stay off until you switch them on again, even after a restart |
| Right | Details; once more to pin them |
| Left | Back to the bar; from there to a second bar that goes up to 200 % |
| Back | Close; the bar also closes by itself after 4 s |
| Pointer | Click or drag the bar, scroll over the panel, click the value for on/off, click the status line for details |

### More than 100 %

The normal bar ends at 100 %. Press Left for a second bar that goes from 0 to 200 %.
**More brightness draws more current.** Only use it if your power supply can handle it or your LED controller limits
the current. That bar is white up to 100 %, yellow up to 130 % and red above. Beyond 100 % very bright areas are
clipped. If more than 100 % is set, the app opens with this bar.

### Details

The details stay open until you close them. Press Right again (or click "Pin") to pin them: all keys then go to the
app below, and only the pointer works on the panel. To release them, launch the app again or click the status line.

The preview shows the LED colors with brightness and saturation, but without smoothing, color temperature and the
current limit of WLED.

| Row | Meaning |
|---|---|
| PicCap | Pictures captured per second |
| HyperHDR | Pictures processed, average (Ø) of the last minute |
| Output | Pictures sent to the LEDs, average of the last minute |
| WLED | Frame rate of the LEDs; "waiting" if nothing is being sent |
| Current | Estimated by WLED, with its limit; yellow close to the limit |
| Picture format | What the TV shows: SDR, HDR10, Dolby Vision |
| HDR conversion | Tone mapping in HyperHDR; yellow if it is off for an HDR picture |
| RAM | Memory in use on the TV |
| Latency | Click "measure" with the pointer, see below |

### Latency

With WLED the app can measure how far the LEDs lag behind the screen. For about 8 seconds a strip at the right edge
of the screen slowly switches between dark and bright (**do not use it if someone is sensitive to flashing light**).
What counts is the time until half of the change has arrived.

- **Latency**: from the screen to WLED, including smoothing. In brackets the middle half of the single results.
- **… to HyperHDR**: the part until HyperHDR has the color, mostly capturing. Only accurate to about 10 ms, because
  HyperHDR reports its colors just every 50 ms.

Use it to compare settings rather than as an absolute value. It does not include the last milliseconds from WLED to
the LEDs or the delay of the TV picture itself, and PicCap captures video in a different way than menus.

## Good to know

- Off is the main switch of HyperHDR, not just the LED device, because HyperHDR switches the LED device on by itself
  as soon as a picture arrives again, for example at the start of a film. PicCap keeps capturing meanwhile.
- The brightness is "Brightness/luminance" (`luminanceGain`) in HyperHDR; 130 % is 1.3 there. The app never
  touches the power limit or WLED.
- In the web UI of HyperHDR the page "Remote control" shows the current value, the page "Image processing" the
  saved one. Saving a change to the colors there also applies the saved brightness.
- **LEDs black with HDR tone mapping?** The color tables that come with HyperHDR for webOS are only filled for
  NV12. Switch on both tone mapping (HyperHDR, Network Services, Flatbuffers Server) and NV12 (PicCap), or neither.
- PicCap does not reconnect when HyperHDR restarts while the TV is on. Stop and start the capture in PicCap.

## Removing it

Uninstall the app, then delete `/var/lib/webosbrew/init.d/ledremote` and `/home/root/.config/ledremote/` on the TV. If the LEDs
were off, switch HyperHDR on again in its web UI.

## Development

Building the package needs only Node.js:

```sh
npm install
npm run package    # creates dist/de.skrworks.ledremote_<version>_all.ipk
```

Deploying uses Telnet with root access. Write the address of your TV to the file `.tv-host` or set `TV_HOST`.

```sh
npm run deploy     # package, copy to the TV, install, restart the service
npm test           # service and latency analysis simulated, then the app in headless Chromium against the real HyperHDR
npm run test:tv    # on the TV: who receives the remote keys, and do brightness and off survive restarts
```

The tests change the brightness and switch the LEDs for a moment; `test:tv` also restarts HyperHDR. The previous
values are restored.

- `app/js/items.js`: menu items; add an object there for a new function
- `app/js/i18n.js`: texts
- `app/js/status.js`, `details.js`, `preview.js`, `latency.js`: status line, rows, LED preview and latency measurement
- `app/js/hyperhdr.js`, `luna.js`: access to HyperHDR and to webOS services
- `app/js/main.js`: keys, pointer, opening and closing
- `app/js/setup.js`, `app/boot/`: the service that remembers the brightness

HyperHDR sends no CORS headers and matches header names case-sensitively, hence WebSocket instead of `fetch()`.

## License

[MIT](LICENSE). Not affiliated with LG, HyperHDR, PicCap or WLED.
