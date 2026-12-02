# Aquarium Lounge

Aquarium Lounge is a desktop first-person architectural rendering in an original Frutiger Aero pavilion. The opening camera looks through a porcelain arch toward a circular aquarium, curved glazing, cream seating, and a reflective lime floor. The original lounge connects to two interior wings.

## Play

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Select **Play**, use **WASD** to move, **Shift** to sprint, and the mouse to look around. The sphere moves when you walk into it. **Escape** pauses and **F3** opens renderer diagnostics. Use **Settings** for field of view, mouse sensitivity, graphics presets, and individual effect controls. If the browser declines pointer lock, drag the viewport to look.

- **Aquarium Gallery.** Go through the turquoise-trimmed arch on the left wall for panoramic kelp tanks, halo lights, and a climbable staircase. Use `?room=gallery` to start here.
- **Bubble Suite.** Turn around at the original spawn and go through the lime-trimmed arch for a tufted chaise, clear bubble pendants, and sunlit arches. Use `?room=suite` to start here.
- **Garden District.** Approach the sliding door by the windows to the right of the original spawn. The promenade leads into the Solarium, Aqua Terminal, and Cloud Observatory. Take either garden ramp to reach the skywalks between their upper floors.


`npm run build` produces the deployable static site in `dist/`. Use `npm run preview` to serve it locally.

## Assets and renderer

- `blender/aquarium-lounge.blend` is the editable scene. `blender/pavilion.py` authors the geometry and materials, lays out the secondary UV channel, produces the lightmaps, and exports the GLB and camera manifest.
- `npm run assets -- all` rebuilds the scene, exports the GLB, bakes lighting, and produces the Cycles references and environment captures. Run `build`, `export`, `bake`, or `reference` instead of `all` to rerun a stage. Set `FRUTIGER_BLENDER` to point at another Blender 5 binary. `FRUTIGER_THREADS`, `FRUTIGER_BAKE_SAMPLES`, and `FRUTIGER_REFERENCE_SAMPLES` override local processing defaults.
- The linear, denoised half-float EXR atlases contain Cycles indirect diffuse lighting plus diffuse illumination with the sun disabled. The directional light and moveable sphere shadow are evaluated in real time. The sphere's ambient component interpolates low-order irradiance from the room captures. `npm run assets -- validate` independently verifies colored bounce onto a neutral receiver.
- The floor uses a clipped, mip-filtered planar pass. Other glossy surfaces use box-projected room captures, with a sky fallback and masked screen-space detail on the WebGPU hybrid path. The browser renders in linear light and uses AgX for display.
- WebGPU defaults to High. Forced WebGL 2 (`?backend=webgl`) defaults to Medium and uses spatial anti-aliasing and the planar/probe paths. WebGPU warm-up errors also trigger the compatibility path. Bloom, occlusion, and graphics pass selection can be inspected or overridden with **F3**.

## Verification

```sh
npx playwright install chromium
npm test
npm run verify:visual
npm run benchmark
node scripts/verify.mjs profile
```

Start the Vite server before visual capture or benchmarking. The browser captures use the same camera poses, vertical FOV, 16:9 output, and exposure as the Cycles references. Browser and Cycles shader implementations and each path's filtering differ. The relevant visual checks are shadow placement, bounce light, material response, and how the room and the sphere appear in the planar reflection.

See `verification/REPORT.md` for the recorded comparisons, browser checks, and benchmark results.
