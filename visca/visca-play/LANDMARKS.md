# Campus reference notes

The scene uses 526 mapped footprints. Of these, 311 use a generic mesh, including 29 named places. The others include repeated housing, greenhouse and classroom styles. A dedicated model is still an estimate. Keep geometry, evidence and gameplay separate from GPS routing.

The [new library construction essay](https://www.vsu.edu.ph/articles/news/1941-photo-essay-construction-of-new-vsu-library-building-now-done) describes three storeys. The model's entrance direction is inferred from the mapped polygon. The [NCRC portfolio](https://ovprei.vsu.edu.ph/portfolio/national-coconut-research-center-visayas/) can help identify the research center once the pictured frontage is matched to a footprint. The [2024 pili planting report](https://amaranth.vsu.edu.ph/feature/661-abels-society-sprouts-environmental-action-with-124-pili-trees-planted-in-vsu) gives planting areas. It does not establish which trees survived or their precise locations.

## Relief and views

The distant hills use [Copernicus DEM GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM). The campus keeps its existing GLO-90 grid, building elevations and mapped shoreline. A 640 m transition outside the walking area connects the two. The mesh uses the campus metre scales, true north along −Z, no vertical exaggeration, and a curvature correction relative to campus. Nominal 30 m surface samples can include tree crowns. The renderer refines the crest to a 32 m grid in X and shortens the Z intervals north of the campus to 32 m across the crest. The remaining 64 m cells use measured midpoints on steep terrain. More distant cells are coarser. Water, hillside colors, vegetation and atmosphere are artistic estimates.

| Viewing area | Camera X, Z (m) | Eye height above sea level in game (m) | Facing |
| --- | --- | --- | --- |
| Athletic Oval | 604, 134 | 14.16 | 62.95° |
| Upper Gate approach | 50, 20 | 12.00 | 66.93° |
| Beach Garden shore | −551, −53 | 2.44 | 67.49° |
| Same shore, seaward | −551, −53 | 2.44 | 270° |

To reproduce the relief, download the [N10E124 source tile](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N10_00_E124_00_DEM/Copernicus_DSM_COG_10_N10_00_E124_00_DEM.tif) and run `node sample-relief.mjs /path/to/tile.tif` from the source folder. The script verifies the file hash before processing. Run `node --test relief.test.mjs` to compare with reference profiles sampled independently through libtiff. The game includes the derived data and makes no terrain requests.

Regional relief produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

## Features added from the campus survey

The [map extract](https://api.openstreetmap.org/api/0.6/map.json?bbox=124.7845,10.7378,124.8064,10.7511) is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL. `survey.js` records the input digest and derived data. It adds four previously absent greenhouse outlines, distinguishes 21 screenhouses, identifies 99 residential buildings, and supplies 25 overlapping field and subplot outlines, four ponds, seven woodland polygons, 16 tree rows and 12 mapped trees. Only [one parcel](https://www.openstreetmap.org/way/1096461274) is explicitly tagged as rice. Crop state and row spacing elsewhere are illustrative.

The [Upper](https://www.openstreetmap.org/way/246194717) and [Lower](https://www.openstreetmap.org/way/360440993) waiting sheds, [gazebo](https://www.openstreetmap.org/way/360440991) and carport have open floors. The [covered Market walk](https://www.openstreetmap.org/way/360102849) connects to two mapped paths. Posts and benches block movement. Pavement at each [crossing](https://www.openstreetmap.org/way/1411367421) stops at the road edges, with white bars clipped to each carriageway. The upper gate footprint uses [the aligned gantry](https://www.openstreetmap.org/way/1463658213). Only short fence runs visible in the [opening photo](https://www.vsu.edu.ph/images/Pasko_2022_2.jpg) are modeled.

The [Library façade](https://www.vsu.edu.ph/images/VSU_Lib4.jpg) and [first floor](https://library.vsu.edu.ph/assets/img/maps/first-floor.jpg) support two door bays and a projecting porch. Its southwest orientation follows the protruding footprint edge, and needs field confirmation. Other comparisons include [Veterinary Medicine](https://cvm.vsu.edu.ph/wp-content/uploads/2020/09/CVM-Facade-1024x660.jpg), [Administration](https://www.vsu.edu.ph/images/IAO_Web_5.png), [Gym construction](https://www.vsu.edu.ph/images/GYM_Visit4.jpg) and [Seafront](https://www.vsu.edu.ph/images/Seafront.jpg). Height, opening count, trim, and roof shape still include estimates. Building types and floor counts are insufficient to reconstruct individual elevations.

`crowns.js` is an adaptation of the [Meta and WRI canopy height maps](https://registry.opendata.aws/dataforgood-fb-forests/) v2, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), source imagery © Maxar. The 5 m aggregate spans −880 ≤ X < 1390 and −790 ≤ Z < 790. It does not cover the easternmost strip. Estimated canopy is not a survey of trunk positions. The renderer prioritizes individual map features, then canopy candidates away from roads, buildings, viewing corridors, ponds and research plots. The [rain tree](https://www.nparks.gov.sg/florafaunaweb/flora/3/1/3106) is a shape reference. Species and individual tree coordinates require field verification.

To regenerate, put the matching OSM response in `campus.json` in a working directory. From [canopy tile 1323300012](https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/1323300012.tif), export the full resolution 512 × 512 byte blocks at zero-based columns 60–63 and rows 15–17, each as uncompressed `<64*row+column>.bin`. Run `node sample-campus.mjs /path/to/working-directory` and check the digests on both generated files. An updated map export can change the inputs and requires fresh checks.
