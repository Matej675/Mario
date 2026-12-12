# Credits

## Libraries (bundled into the build)

| Library | License |
|---|---|
| [three.js](https://threejs.org) (including its KTX2, glTF, HDR and Meshopt loaders and the Basis Universal transcoder) | MIT / Apache-2.0 (Basis) |
| [Rapier](https://rapier.rs) (`@dimforge/rapier3d-compat`) | Apache-2.0 |
| [PeerJS](https://peerjs.com) | MIT |
| [node-qrcode](https://github.com/soldair/node-qrcode) | MIT |

## Car

**Car Concept** from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept)
© 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick.
Licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
It was built from the public-domain (CC0) ["Free Concept Car 004"](https://sketchfab.com/3d-models/free-concept-car-004-public-domain-cc0-4cba124633eb494eadc3bb0c4660ad7e) by Unity Fan.

Changes made for this game:
- The Khronos and 3D Commerce logos are removed.
- The licence plate is replaced with a new plate texture ("TR 2026").
- The tyre sidewall textures are cleaned up.
- The mesh is simplified and the textures are resized and recompressed to KTX2 and Meshopt.
- The materials are re-tuned at runtime.

The source asset's logos are Khronos trademarks; none of them are shipped here.

## Poly Haven assets (CC0)

All of these are from [Poly Haven](https://polyhaven.com) and are released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Credit isn't required, but the authors deserve it.

| Asset | Author(s) | Used for |
|---|---|---|
| [Alps Field](https://polyhaven.com/a/alps_field) (HDRI) | Andreas Mischok | Lighting, reflections, sky and mountain backdrop |
| [Clean Asphalt](https://polyhaven.com/a/clean_asphalt) | Dimitrios Savva | Track surface, shoulders |
| [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni | Grass detail |
| [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) | Rob Tuytel | Large-scale meadow colour |
| [Gravel Floor 02](https://polyhaven.com/a/gravel_floor_02) | Jenelle van Heerden, Dimitrios Savva | Gravel traps, worn verges |
| [Rocky Terrain 02](https://polyhaven.com/a/rocky_terrain_02) | Amal Kumar | Rock on steep slopes |
| [Concrete Floor 02](https://polyhaven.com/a/concrete_floor_02) | Rob Tuytel | Concrete barriers |
| [Old Tyre](https://polyhaven.com/a/old_tyre) | MP | Tyre walls |
| [Rock 07](https://polyhaven.com/a/rock_07) | Jenelle van Heerden | Rocks |
| [Shrub 02](https://polyhaven.com/a/shrub_02) | Rico Cilliers | Shrubs |
| [Flood Lights](https://polyhaven.com/a/flood_lights) | James Ray Cock | Floodlight towers |

The textures were downscaled and converted to KTX2. The models were simplified, with KTX2 textures and Meshopt-compressed geometry. Both steps are done by `app/scripts/assets/build.mjs`.

## Made for this game

These were generated in code and have no third-party source:
- the trees, grandstand, crowd, pit building and start gantry
- the advertising boards (all brand names are made up)
- the curbs, the road markings and the particle and skid-mark effects
- the synthesized engine and tyre sounds
