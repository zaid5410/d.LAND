# State outlines: source

`malaysia-states.json` holds simplified outlines of Malaysia's 13 states and 3 federal territories, drawn by the interactive state map (ticket 28; ARCHITECTURE.md §10.5, D21). The map is illustrative: these are **not** authoritative boundaries and **not** a cadastral map.

| | |
|---|---|
| **Source** | [Natural Earth](https://www.naturalearthdata.com/) 1:10m Cultural Vectors, *Admin 1 – States, Provinces* (`ne_10m_admin_1_states_provinces`) |
| **Version** | v5.1.2 |
| **File** | `geojson/ne_10m_admin_1_states_provinces.geojson` from the `v5.1.2` tag of the Natural Earth repository: <https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_1_states_provinces.geojson> |
| **SHA-256** | `22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5` |
| **Licence** | Public domain. Natural Earth's terms: "No permission is needed to use Natural Earth. Crediting the authors is unnecessary." We credit it anyway, in the map's caption. |

## How it was simplified

`npm run geo:build -- <path to the file above>` (`scripts/build-geo.ts`, with the settings in `scripts/lib/geo.ts`) runs [mapshaper](https://github.com/mbloch/mapshaper) 0.8.18 (a development dependency, pinned to that exact version so a rebuild gives the same bytes; MPL-2.0; nothing from it is shipped):

1. Keep the 16 features whose `adm0_a3` is `MYS`, and only their `iso_3166_2` code.
2. Split them into single polygons and drop islands under **40 km²**. Langkawi, Penang Island, Labuan, Banggi, Bruit and Malaysia's part of Sebatik stay.
3. Join each state's polygons again.
4. Simplify with Visvalingam (weighted), keeping **10%** of the points, without removing any state's last shape. Neighbouring states keep their shared borders, because mapshaper simplifies the shared arcs once.
5. Round to **3 decimal places** (about 100 m).

The script then names each feature by its ISO 3166-2 code exactly as `lib/config/geography.ts` and the parcel data spell it (for example `MY-07` is "Pulau Pinang" and `MY-14` is "W.P. Kuala Lumpur"), and writes them in that file's order. It fails if a code is missing, repeated or unknown, and refuses any source file whose SHA-256 differs from the one above.

The result is about 9 KB (609 points in 21 polygons). Selangor's outline has holes where Kuala Lumpur and Putrajaya are, so the map draws it with `fill-rule: evenodd`.

## Checking it

Download the file above, then run:

```bash
npm run geo:build -- path/to/ne_10m_admin_1_states_provinces.geojson --check
```

It rebuilds in memory and fails if the result differs from the bundled file by a single byte. `tests/geo.test.ts` checks that the bundle holds exactly the 16 states and territories, named as `geography.ts` names them.
