# Character asset specification

The game loads players from `public/models/player.glb` (striker, close-up) and
`public/models/player_lod.glb` (everyone else). Replace those two files with a model that
meets this specification and it is used as-is: kit colours, names, numbers, bat grip IK and
all animation are applied at run time by `src/animation/PlayerModel.ts`.

FBX is not loaded directly. Convert it with Blender (`tools/blender/`), which is also where
Mixamo/Rigify/UE skeletons are renamed to the bone names below.

## File

| | |
|---|---|
| Format | glTF 2.0 binary (`.glb`), one file per LOD, +Y up, metres, facing +Z |
| Pose | A-pose or T-pose bind, feet on y = 0, height 1.78–1.85 m |
| Compression | meshopt (`npx @gltf-transform/cli meshopt in.glb out.glb`). Draco is not wired up |
| Textures | PNG or JPEG embedded in the GLB; KTX2/Basis is not wired up yet |
| Texture size | 1024² for body/kit on LOD0, 512² on LOD1 |
| Maps used | normal (tangent space, OpenGL +Y), roughness (glTF ORM packing), ambient occlusion, vertex colour `COLOR_0` as baked AO |
| Maps ignored | base colour (the kit sets colour and prints the jersey), emissive, clear-coat, sheen |

## Polygon budget (triangles)

| LOD | Used for | Budget |
|---|---|---|
| 0 | striker | 40,000 including equipment |
| 1 | bowler, keeper, fielders, umpire, non-striker (14 on screen) | 8,000 |

At most 4 bone influences per vertex, one skeleton per file, no morph targets required.

## Skeleton (bone names are matched exactly)

`pelvis`, `spine_01`, `spine_02`, `spine_03`, `neck_01`, `head`,
`clavicle_l|r`, `upperarm_l|r`, `lowerarm_l|r`, `hand_l|r`,
`thigh_l|r`, `calf_l|r`, `foot_l|r`, `ball_l|r`,
fingers `index|middle|ring|pinky|thumb_01..03_l|r`.

This is the Unreal mannequin naming. Extra bones (twist, IK, face) are allowed and left at
bind pose. Limb lengths are read from the file, so proportions are the model's own.

## Mesh parts (object names are matched exactly; unknown names are discarded)

Body: `skin`, `hands`, `eyes`, `hair`.
Kit: `jersey`, `trousers`, `shoes`, `soles`.
Equipment, shown per player: `helmet`, `grille`, `vents`, `cap`, `hat`, `pads`, `straps`, `buckles`, `gloves`.

`jersey` UVs: front of the shirt in the left half of the texture, back in the right half,
upright, undistorted. The name, number, sponsor and crest are printed there.

## Animation

Clips in the GLB are currently ignored: every pose comes from the game's own rig, retargeted
onto the bones above each frame, with two-bone IK locking both gloves to the bat handle.
