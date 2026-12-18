# <img src="https://raw.githubusercontent.com/ChrisKra/ha-electricity-cost-card/main/brand/icon.png" alt="" width="56" align="absmiddle"> Electricity Cost Card

[![Validate](https://github.com/ChrisKra/ha-electricity-cost-card/actions/workflows/validate.yml/badge.svg)](https://github.com/ChrisKra/ha-electricity-cost-card/actions/workflows/validate.yml)

A Home Assistant dashboard card for your monthly electricity cost: this month's cost, a projection for the whole month and the consumption so far, above a monthly bar chart with an optional budget line (e.g. your monthly advance payment).

<p>
  <img src="https://raw.githubusercontent.com/ChrisKra/ha-electricity-cost-card/main/images/card-light.png" alt="Electricity Cost Card – clean design" width="49%">
  <img src="https://raw.githubusercontent.com/ChrisKra/ha-electricity-cost-card/main/images/card-dark.png" alt="Electricity Cost Card – dark design" width="49%">
</p>

- **Header values**: cost so far, projected cost for the month, consumption so far
- **Monthly bar chart** from Home Assistant's long-term statistics; the current month shows the projection as a light bar behind the actual cost
- **Budget line** and a status chip that tells you how far the projection is over or under it
- **Generic**: plug in a cost sensor, or just an energy sensor plus a price; sensors may reset monthly or count up forever
- Two designs (`clean` follows your theme, `dark` is a deep green tile), visual editor support, no other custom cards required

## Installation

### HACS (recommended)

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=ChrisKra&repository=ha-electricity-cost-card&category=plugin)

Or add it by hand:

1. Open **HACS** → menu (⋮) → **Custom repositories**
2. Add `https://github.com/ChrisKra/ha-electricity-cost-card` with type **Dashboard**
3. Download **Electricity Cost Card** and reload your browser

### Manual

1. Download `electricity-cost-card.js` from the latest release
2. Copy it to `config/www/`
3. Add a dashboard resource: `/local/electricity-cost-card.js` (type: JavaScript module)

## Usage

With a sensor that already holds this month's cost:

```yaml
type: custom:electricity-cost-card
cost_entity: sensor.electricity_cost_monthly
```

Without a cost sensor, the cost is calculated from consumption × price + base fee:

```yaml
type: custom:electricity-cost-card
consumption_entity: sensor.electricity_consumption_monthly
price: 0.30
base_fee: 11
```

Full example:

```yaml
type: custom:electricity-cost-card
title: Electricity Cost
variant: dark
months: 12
cost_entity: sensor.electricity_cost_monthly
consumption_entity: sensor.electricity_consumption_monthly
price_entity: input_number.electricity_price
base_fee_entity: input_number.electricity_base_fee
budget: 50
budget_label: Advance payment
```

### How the values are calculated

| Value | Calculation |
| --- | --- |
| This month | State of `cost_entity`; without it `consumption × price + base fee` (base fee pro-rated by days elapsed) |
| Projected | Used so far + remaining days × your average daily use over the last `projection_days` complete days, then × price + base fee. Without consumption/price, the cost sensor's own daily increase is used |
| Past months | Monthly long-term statistics of `cost_entity`; without it, monthly consumption × current price + base fee |

The default 90-day average smooths out unusual weeks (a holiday away, a few cold days) and isn't thrown off by the first days of a month; set a shorter `projection_days` if it should react faster to changes. It needs at least 3 days of daily statistics; until then, or with `projection: linear`, the card extrapolates this month's average: `used so far × days in month ÷ days elapsed`.

The history is cached in the browser, so after the first visit the chart appears instantly and is refreshed in the background.

Sensors need a `state_class` (`total` or `total_increasing`, or `measurement`) so that Home Assistant records long-term statistics for them.

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `cost_entity` | entity | – | This month's electricity cost. Required unless `consumption_entity` and a price are set |
| `cost_entity_type` | `monthly` \| `total` | `monthly` | `monthly`: the sensor resets every month. `total`: it only ever counts up |
| `consumption_entity` | entity | – | This month's energy consumption (kWh) |
| `consumption_entity_type` | `monthly` \| `total` | `monthly` | As above, for the consumption sensor |
| `price_entity` / `price` | entity / number | – | Price per kWh. The entity wins if both are set |
| `base_fee_entity` / `base_fee` | entity / number | `0` | Fixed monthly fee |
| `budget_entity` / `budget` | entity / number | – | Draws a dashed budget line and the over/under chip |
| `budget_label` | string | `Budget` | Name of the budget in the chip and the line's tooltip |
| `title` | string | `Electricity Cost` | Card title |
| `variant` | `clean` \| `dark` | `clean` | Design |
| `months` | number | `7` | Number of bars shown, current month included |
| `max` | number | auto | Fixed y-axis maximum |
| `currency` | string | unit of `cost_entity`, else `€` | Currency symbol |
| `decimals` | number | `1` | Decimals of the header values |
| `chart_height` | number | `220` | Chart height in px |
| `projection` | `recent` \| `linear` | `recent` | Base the projection on the recent daily average, or on this month's average |
| `projection_days` | number | `90` | Days used for the daily average. Shorter (e.g. `7`) reacts faster to changes, longer smooths out unusual weeks |
| `show_header` | boolean | `true` | Show the three header values |
| `show_status` | boolean | `true` | Show the over/under budget chip |
| `cost_label`, `projected_label`, `consumption_label` | string | `This month`, `Projected`, `Consumption` | Header labels |
| `colors` | map | per variant | Colour overrides, see below |

### Colours

Any subset can be overridden:

```yaml
colors:
  cost: "#27ae60"
  projected: "var(--primary-text-color)"
  projected_bar: "rgba(39,174,96,0.22)"
  consumption: "#2980b9"
  budget: "#27ae60"
```

## License

MIT
