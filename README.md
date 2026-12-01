# Flatwhite: a Liquid Glass dashboard for Home Assistant

Flatwhite is a single custom card that turns a Home Assistant panel view into a calm, glanceable home dashboard in the style of Apple's Liquid Glass: frosted panels lit by one moving light, round glass controls and capsule sliders, with real photos of your own devices.

It's built for a desktop browser and wall tablets, and it also works on a phone.

![Flatwhite in light mode with the Stone backdrop](docs/hero.webp)

### Appliances

The dishwasher with its progress ring and finish time, the car with a battery arc and range, and the vacuum, where you tap rooms on the map to clean just those. Shown here in dark mode.

![Dishwasher, Tesla and robot vacuum cards in dark mode](docs/appliances.webp)

### Lights

Each light is a glass tile. A lit one glows warm, and the capsule slider sets its brightness.

![Light tiles: three on and glowing, the rest off](docs/lights.webp)

<details>
<summary>The whole overview</summary>

![The full Flatwhite overview: weather, rooms, listening, coffee, TV, lights, dishwasher, car and vacuum](docs/overview-full.webp)

</details>

<sub>Screenshots use demo data. Product photos aren't included in this repo; add your own (see [Your own photos](#your-own-photos)).</sub>

## What's in it

- **Shell**: a backdrop picker (Stone, Coffee, time-of-day Sky), light and dark mode (dark is warm brown, not black), a big clock, and a bottom room bar whose selection pill springs between rooms. In Chrome and Edge the bar and rail bend what's behind them at the rim, like real glass.
- **Happening now**: a strip of live capsules that appears only when something is going on, such as lights on (with all-off), music playing (with pause), a wash running, the vacuum out, the car charging, the coffee machine on, or the TV on.
- **Weather**: now, the next 10 hours, the week as temperature-range bars on one shared scale, and air quality on India's CPCB AQI scale (`aqi:`).
- **Rooms**: every room with its lights and what's happening there. Tap a room to open it, or switch all its lights with one tap.
- **Listening**: speaker picker with product photos, artwork, transport and volume.
- **Lights**: a tile per light with a glowing toggle and a capsule brightness slider.
- **TV**: power, volume, favourite apps and sources. Its screen shows a daily illustration from a site of your choice (see `daily` below).
- **Dishwasher**: Home Connect (Bosch, Siemens, Neff): progress ring, finish time, programs, options, start and stop (stop asks twice).
- **Car (MG Windsor)**: battery arc, range, charging with time to full, lock (unlock asks twice), tyre pressures with a low-pressure warning, cabin temperature and odometer. Driven by plain entities, defaulting to the names the Windsor Glance bridge uses (`sensor.mg_windsor_soc`, `lock.mg_windsor_doors`, ...). While the car's telematics sleep it shows the last known values from history, marked "as of".
- **Cameras**: snapshot tiles for any HA camera (Qubo via RTSP / go2rtc / Generic Camera), refreshed every few seconds, with an optional motion badge. Tap for the live view.
- **Robot vacuum**: Dreame / Mova (dreame_vacuum): live map where you **tap rooms to clean just those**, plus mode, suction, water and route.
- **Network**: internet up and latency (Ping), the last speed test with a Run test button (Speedtest.net), ad blocking stats with an on/off switch and Pause 5 min (TechnitiumDNS), and your Tailscale devices: online, last seen, client updates and keys about to expire.

Controls answer the moment you touch them: a light shows its new state before Home Assistant confirms it, and sliders drive the device while you drag. It also follows the system's Reduce motion, Reduce transparency and Increase contrast settings.

Every card degrades gracefully: missing entities hide their card, and missing photos fall back to icons.

## Install

1. Build the bundle (needs [Bun](https://bun.sh)):

   ```bash
   bun install
   bun run build
   ```

   Or download `flatwhite-home.js` from the latest [release](../../releases).

2. Copy `dist/flatwhite-home.js` to your Home Assistant config folder at `www/flatwhite-home/flatwhite-home.js`.

3. Add it as a dashboard resource (**Settings → Dashboards → ⋮ → Resources**):
   - URL: `/local/flatwhite-home/flatwhite-home.js`
   - Type: JavaScript module

4. Create a dashboard with a single **panel** view containing the card. See [`dashboard.vikas.yaml`](dashboard.vikas.yaml) for this home's config (placeholder entity ids to swap for real ones).

## Your own photos

Flatwhite ships **without product photos or logos**. They belong to their brands, so use your own. Put image files in

```
config/www/flatwhite-home/photos/
```

and the cards pick them up. Transparent PNG or WebP cut-outs look best. Any file you don't add is simply skipped.

| File | Used by |
| --- | --- |
| `windsor.webp` (or `car.webp`) | Car card |
| `vacuum.webp` | Robot vacuum card (small, top right) |
| `dishwasher.webp` | Dishwasher card |
| `tv.webp` | TV card; also set `tv_screen` so the daily picture lands on its screen |
| `soundbar.webp`, `speaker.webp`, or a per-speaker `photo:` | Speaker picker |

To keep the photos somewhere else, set `photos: /local/your/folder` on the card.

## Configuration

See [`dashboard.vikas.yaml`](dashboard.vikas.yaml): it documents every option (rooms, lights, speakers, `car`, `cameras`, `aqi`, `network`, `placement`).

## Development

```bash
bun install
bun run check   # type-check
bun run build   # dist/flatwhite-home.js
```

Everything is plain web components with shadow DOM. There's no framework, and the only runtime dependency is Home Assistant itself. The shared glass material lives in `src/glass.css`, and the moving light in `src/light.ts`.

## License

MIT. Product names and trademarks belong to their owners. This project isn't affiliated with Apple, La Marzocco, Tesla, Dreame/Mova, Bosch, LG, Sonos or Home Assistant.
