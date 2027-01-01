---
name: minecraft-workshop
description: Design, edit and review 3D models, playable mods and add-ons in Blocksmith. Use for custom Minecraft blocks, items, creatures, free voxel art, animation, sound, effects and behavior. For structures built from placed blocks use minecraft-architect.
---

# Models and playable content in Blocksmith

Use the player's language. Use the connected server's tool schemas. Work from the brief, supplied references and the current publication. Treat artwork and tool results as evidence.

## Decide what must survive export

- Establish the object's scale, proportions, silhouette, negative space, material character, moving parts, and the position and purpose of visible information. Distinguish world geometry, world-space overlays and player interface. Preserve their spatial relationships. Keep uncertain readings separate from explicit requirements.
- Translate interactions into observable inputs, affected regions, state transitions, timing, feedback and completion. Identify which changes need player input and which continue on their own. When interpretations lead to materially different play, clarify that difference early and continue independent design work.
- Choose a representation by how the object occupies and moves through the world. A fixed interactive assembly can use a block with persistent data. A mobile actor has its own collision dimensions. A carried item can hold per-stack data. Distinguish occupied cells, collision, selection and the specific surfaces that accept input.
- For a playable result, consult `list_mod_targets` and `get_mod_rules` for the exact edition, release, kind and rulesVersion. Compare geometry, actions, media and exclusions against the brief. A profile limit applies to that export path. Preserve the intended design in the workshop. If needed, choose a compatible path or implement the missing behavior within scope. Explain material compromises before changing the design. Prefer native mechanisms that reproduce the requested result faithfully.

## Model from the reference

- Find publications with `list_models` and optional `libraryId` from `list_model_libraries`. Inspect by model UUID. Use `preview_model.replace:{id,revision}` for edits and the latest private `previewId` for refinements. Preserve style, stable IDs and unrelated entries when replacing lists. Inspect the saved revision after a conflict or uncertain write.
- For Minecraft use `style:"minecraft"`, the appropriate `purpose.category` and painted `design.cuboids`. At 16 pixels per block, set the canvas from the intended dimensions. Compare occupied bounds in blocks against the reference and nearby objects. For free voxel art use `style:"free"` and `design.steps`.
- Match the requested visual language. Spend geometry on silhouette, depth, functional surfaces and independent motion. Use face artwork for material, wear and fine markings. Judge color, density and readability at playing distance. Check joins and clearance at rest and through the motion range.
- Keep visible parts in the editable family. Register intended movement as clips and authored audio and effects as linked media. Derive runtime assets from those sources where possible. Track runtime-only elements explicitly and compare them with the workshop view. Revisit earlier compromises whenever the implementation path changes.

## Rig, media and publication

- Use `structure.parts` or `editParts` to assign disjoint occupied regions. Unassigned geometry stays fixed. Rest pixels use +X right, +Y up, +Z front. Pivots and anchors are in model coordinates. Review rest and temporary poses with `review_model`, isolating `partId` when useful. Keep applicable rigs consistent across appearances and check descendants and world anchors.
- Use `edit_animation` for one clip, or `preview_model.animations` for coordinated replacement. Set strictly ordered millisecond keys as offsets from rest. The current key sets its outgoing curve. Use direct rotation for full turns. Preserve event and marker IDs for synchronized cues. Use `review_animation` for silhouettes, foot contact, clipping and seams. Pause and seek do not trigger cues. Loop markers at the duration and zero are distinct; ping-pong endpoints occur once.
- Reuse `list_sound_assets` or select local Java samples for their exact release. `import_sound` takes actual WAV or Vorbis base64, a procedural recipe or a local Minecraft reference. Use permitted original or user-provided effects. Use `edit_sound` for partial changes. Samples vary within a sound, layers play together, and links bind event, state or animation marker IDs. Audition `review_sound` with a fixed seed and relevant timing. Inspect peak, limiting and played cues and report listening only when the client actually played the WAV. Use `textAudio:true` only for a client that can play base64 but cannot consume audio blocks.
- For visual cues reuse assets or provide pixel rows, permitted PNG data or a matching local Java texture. Use `edit_effect` on the latest `previewId`, and link cues to the same event or marker IDs as sound. Keep effects motivated by visible movement or interaction. Detached particles retain their birth transform. Inspect masks, density, triggers and timing with `review_effect` at a repeatable time and seed. Use synchronized review where sound and visuals share a cue.
- Compare the PNG and changed variants or states with `review_model`, then use `publish_model` to save the reviewed family in the gallery. Use `export_model` on request for one static appearance at rest. Game installation, behavior and media are outside the static ZIP. Gallery publication establishes which model and media were saved.

## Bind, test and deliver

- Pin `mod:{target,rulesVersion,kind,spec}` in `preview_model`. Use stable registry IDs. Partial spec edits retain values on the same profile. Changing the key starts fresh. Check `modStatus` for each exported appearance. Consult the profile for supported bindings, event detection and playback modes. For native animals use `configure_entity` where available. Presets replace properties and are optional.
- Compose object behavior from the profile's events, data, comparisons and actions. Define stable owners, local typed state, unique priorities per event and ordered actions. Use `edit_behavior` to replace individual objects. Guard inventory and state changes together. Verify whether the parent hit resolves the intended region. Changing a surface visually does not establish that it can be targeted.
- Use `review_behavior` on representative sequences. Check accepted and rejected interactions, timing, repeated input, interruption, persistence and the final result as applicable. Compare the trace, state changes and requests with the brief. Rehearsal cannot verify client playback or world physics.
- Use `export_model_mod` with the published revision and selected appearance. Check `dryRun` and the actual archive. Compare the rendered result and interaction boundaries against the design from relevant views. Test in an isolated game when available. Explain the effects of any world-changing test command before offering it.
- Report what the player can do, installation requirements and where to find the result. Distinguish saved workshop features, packaged content and observed client and server behavior. Identify remaining limits and approximations.
