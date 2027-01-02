# Stylized 3D Asset Pipeline (Target A / B / C → Playable Browser + PC Game)

This project is architected so **designers and 3D artists can drop in polished `.glb` models and illustrated UI sprites without editing gameplay or netcode**.

## 1. Dropping in Sculpted 3D Characters (Target B Quality)

The client automatically detects rigged `.glb` models in `apps/client/public/assets/models/`:

| Archetype | Drop-in Path | Recommended Animation Clips (Mixamo / Blender) |
|---|---|---|
| **NEVA (#9 Striker)** | `apps/client/public/assets/models/neva.glb` | `Idle`, `Run`, `Kick`, `Hit` |
| **BRAM (#4 Enforcer)** | `apps/client/public/assets/models/bram.glb` | `Idle`, `Run`, `Kick`, `Hit` |
| **RUEDA (#10 Trickster)** | `apps/client/public/assets/models/rueda.glb` | `Idle`, `Run`, `Kick`, `Hit` |
| **KAZ (#1 Sweeper)** | `apps/client/public/assets/models/kaz.glb` | `Idle`, `Run`, `Kick`, `Hit` |

### Fast 3-Step Workflow From Our Approved Concept Art (`concept-b-characters.jpg`)
1. **Generate or Sculpt Base Mesh:** Upload cropped character from `concept-b-characters.jpg` into **Meshy / Tripo3D / Rodin** (or sculpt in **Blender**), targeting **8k–15k triangles** with clean matte-satin PBR color textures (`1024×1024`).
2. **Auto-Rig & Animate (Free):** Upload `.fbx`/`.glb` to **Mixamo** (auto-rig humanoid skeleton in 60 seconds) and export `Idle`, `Run`, and `Soccer Kick` clips combined into one `.glb` in Blender.
3. **Drop & Refresh:** Save into `apps/client/public/assets/models/<name>.glb` and refresh `http://localhost:5173/`. `AssetLoader.ts` auto-normalizes character scale to `2.35` world units and binds `AnimationMixer` automatically!

## 2. Illustrated UI & Card Art (`apps/client/public/assets/ui/`)

All Draft Card illustrations live as standard images in `apps/client/public/assets/ui/`:
- `card-cleats.jpg`
- `card-phoenix.jpg`
- `card-parry.jpg`
- `card-smash.jpg`
- `card-springs.jpg`
- `card-ghost.jpg`

Swap any file with updated artwork and reload instantly.
