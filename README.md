# Cooking probe card

Home Assistant dashboard card for one Weber iGrill 2 probe: current temperature,
last hour's chart, target controls and estimated ready time.

```yaml
type: custom:cooking-probe-card
probe: 1              # 1-4
presets: [63, 75, 95] # optional, °C
```

## Requirements

Entity ids are hard-coded, with `N` as the probe number:

| Entity | Provided by |
|---|---|
| `sensor.olimex_esp32_poe_igrill_v2_temp_probe_N` | ESPHome (`bendikwa/esphome-igrill`) |
| `input_number.igrill_probe_target_N` | `misc/input_numbers.yaml` |
| `sensor.igrill_probe_N_ready_at` | `templates/igrill_eta.yaml` |

The card does not hide itself for an unplugged probe; wrap it in a conditional
card. The error margins shown with the estimate were measured on three cooks.

## Deploy

```sh
docker cp cooking-probe-card.js homeassistant-home-assistant:/config/www/
```

Then raise `?v=` on the `/local/cooking-probe-card.js` dashboard resource
(Settings > Dashboards > Resources) and reload the page.
