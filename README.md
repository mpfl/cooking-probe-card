# Cooking probe card

Home Assistant dashboard card for one cooking probe: current temperature, last
hour's chart, target controls and estimated ready time.

```yaml
type: custom:cooking-probe-card
temperature_entity: sensor.probe_temperature
target_entity: input_number.probe_target   # optional
ready_entity: sensor.probe_ready_at        # optional
name: Probe 1                              # optional
presets: [63, 75, 95]                      # optional
```

| Option | Entity | Without it |
|---|---|---|
| `temperature_entity` | Temperature sensor; its unit is displayed | Required |
| `target_entity` | `input_number` or `number`; its min, max and step apply, 0 is off | No target controls or line |
| `ready_entity` | Timestamp sensor with the predicted finish time | No estimate |
| `name` | | The sensor's friendly name |
| `presets` | | 63, 75, 95 (°C) |

A temperature of exactly 0 is treated as an unplugged probe and left off the
chart. The card does not hide itself; wrap it in a conditional card. The error
margins shown with the estimate were measured on three cooks with an iGrill 2.

## Deploy

```sh
docker cp cooking-probe-card.js homeassistant-home-assistant:/config/www/
```

Then raise `?v=` on the `/local/cooking-probe-card.js` dashboard resource
(Settings > Dashboards > Resources) and reload the page.
