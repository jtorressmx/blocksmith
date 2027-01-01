# Work with terrain and worlds in Blocksmith

For a closed Java save in the selected Fabric release, use `inspect_saved_blocks` with its exact save label and up to 64 absolute positions. Probe both the source and neighboring eye or foot cells. Compare block IDs and properties with the intended placements, including modded namespaces. Block light and skylight are independent stored levels. Missing data is unknown. Neither proves visual brightness, transparency, collision or a working renderer.

## Design a playable biome map

1. For a hand-built map, choose a version with `list_versions.biomeMap`. Use `create_biome_map` with a name, version and design. Start with `dryRun:true`. This needs no seed, save, Fabric or dedicated server. Choose one native biome. Shape a distinctive silhouette, circulation, landmarks and sight lines for the brief.
2. Draw a simple polygon with 3–96 XZ grid corners from −127 to 127. Leave out the repeated closing vertex. The interior must connect along block faces. The exporter places invisible barriers immediately outside the contour from Y −64 to 319, including diagonal corners. Keep the playable floor at Y −64 intact. Use ridges, trees, ice cliffs or walls to help players read the edge. Beyond it is void.
3. Start at ground Y 64 or set `height`. Paint broad hills and basins before paths and level foundations. Each stroke follows one XZ block or a polyline. Its radius receives the specified absolute height and/or surface. Fade adds a sloped shoulder. Optional `waterY` floods low areas up to 16 blocks deep. Put `spawn` on a dry, open approach. Inspect the north-up PNG, gold boundary, red spawn and height range. Revise until ready, then repeat the full design once with `dryRun:false`. This saves the terrain. Use the returned ID and revision for subsequent edits.
4. For an ice fortress, a starting design could be

   ```json
   {
      "biome": "ice_spikes",
      "outline": [
         [-86, -56],
         [-12, -93],
         [74, -49],
         [57, 8],
         [87, 53],
         [8, 96],
         [-73, 67]
      ],
      "spawn": [0, 65],
      "strokes": [
         {
            "path": [
               [-70, 38],
               [-59, -37],
               [-8, -77]
            ],
            "radius": 5,
            "height": 95,
            "fade": 25,
            "surface": "packed_ice"
         },
         {
            "path": [
               [36, 48],
               [46, 18]
            ],
            "radius": 10,
            "height": 62,
            "fade": 5,
            "surface": "blue_ice"
         },
         { "path": [[0, -20]], "radius": 31, "height": 64 },
         {
            "path": [
               [0, 65],
               [-7, 36],
               [0, 10]
            ],
            "radius": 2,
            "height": 64,
            "surface": "packed_ice"
         }
      ]
   }
   ```

5. The terrain is the base. Survey columns with `inspect_terrain`, add zones and waypoints, then use `edit_blocks` drafts to build the fortress, gate, towers, usable rooms, lit approach, vegetation and ice formations. Adapt these to the actual brief. Use terrain cuts and restores for later earthworks. The terrain and automatic perimeter leave 250,000 blocks for construction. Keep every placement inside the polygon and the spawn column clear above its original solid landing.
6. Render the full site, inspect detail cuts and run `review_project` with an explicit route from the returned spawn to the main destinations. The route check crosses solid terrain without jumps. Add stairs where needed. Review and commit the final draft. Use `export_world` on that revision with `type:"terrain"`. The archive opens in Adventure mode. Report spawn, boundaries and installation steps. For an existing map, recover the outline and spawn from `inspect_project.world.biomeMap` and `world.target`.

## Work with a save or seed

- Start with `list_versions.terrain.sources` and `worldFormat` for the selected edition and release. A seed generates new vanilla terrain. For Bedrock seed generation with only `save` available, consult `manage_bedrock_server` with `action:"status"`. Installing the optional Windows dependency requires the player's explicit consent to the linked terms and download.
- Use `list_saved_worlds` for the selected edition. Ask the player to save and close a game before using it. For a folder, ZIP or mcworld explicitly selected by the player, use `open_world` and retain its temporary save label within the same connection. Release it with `close_world` after using that selection.
- Preview with `inspect_world_area`. North is up, stripes mark missing chunks, and the response gives northwest coordinates and surface elevations. Reuse the selected save, version, target `x,z` and radius in `create_project.world`. `prepare_world_area` generates missing chunks for a requested preview; `savedOnly:true` keeps gaps. Use `load_saved_chunks` with the current revision to fill existing gaps from saved chunks without generation. Keep any separately opened source available through that operation.
- Survey `inspect_terrain` at `targetXZ` and foundation columns to distinguish surface, bed and water depth. Check `read_region` with `layer:"original"`, `"terrain"` or `"model"` for exact source, cut or authored states. Bedrock terrain can include secondary liquids after `+`. Preserve existing structures. Use `edit_blocks` with `terrain:"clear"` or `terrain:"restore"`, corners and optional `only` IDs to change the base within the footprint. Build real floor blocks below grade. Inspect the scene and use `render_project.modelOnly:true` if the model needs a separate check.
- Use the approved revision for exports. `export_litematic` and `export_mcstructure` save the model or a zone without terrain or cuts. `export_world` creates a new world archive when the version advertises `worldFormat`. Use `terrain` for the saved fragment with cuts, `flat` for ground with room below, or `void` when the build should have no ground. Apply the returned `offsetY` to project coordinates in the exported world. Explain the fragment boundary and any compatibility warnings.
