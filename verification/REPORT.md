# Aquarium Lounge verification

## Visual comparison

The browser captures and Cycles renders use the same camera position, direction, vertical field of view, 1920 × 1080 framing, and neutral exposure. WebGPU uses High and WebGL 2 uses Medium with the capture resolution locked.

| View | Cycles | WebGPU | WebGL 2 |
| --- | --- | --- | --- |
| Entrance | [Image](cycles/entrance.png) | [Image](browser/webgpu-entrance.png) | [Image](browser/webgl2-entrance.png) |
| Aquarium | [Image](cycles/aquarium.png) | [Image](browser/webgpu-aquarium.png) | [Image](browser/webgl2-aquarium.png) |
| Window | [Image](cycles/window.png) | [Image](browser/webgpu-window.png) | [Image](browser/webgl2-window.png) |
| Aquarium Gallery | [Image](cycles/gallery.png) | [Image](browser/webgpu-gallery.png) | [Image](browser/webgl2-gallery.png) |
| Bubble Suite | [Image](cycles/suite.png) | [Image](browser/webgpu-suite.png) | [Image](browser/webgl2-suite.png) |

The entrance arch, fish tank outline, and major floor and wall shadows align across the matching views. Window and seating detail remain visible in the planar floor reflection. In the sphere pair, the contact shadow and reflected highlight update as the sphere changes position. [Before](browser/sphere-before.png) · [After](browser/sphere-after.png)

The Blender neutral-receiver fixture measured red indirect illumination at 17.32 times green next to a red diffuse wall. This checks that the color-independent diffuse bake preserves colored bounce. The lounge's atlases use Blender's compositor denoiser and 16-bit float EXR storage. [Fixture result](albedo-neutral-bounce.json)

## Compatibility

- Chromium rendered the same TSL smoke geometry on WebGPU and forced WebGL 2. The full scene was captured on both backends.
- Safari 27.2 on macOS rendered the lounge with the native WebGPU backend and the High preset during interactive inspection. Chromium exercised the automated input flows.
- The compatibility path uses planar/probe reflections and spatial anti-aliasing. Screen-space reflections and temporal anti-aliasing are enabled on the tested WebGPU High path.
- The aquarium is a deliberately shallow stage with transmissive glazing, a lit curved back, and procedural caustics. The browser's reflection and lighting responses differ from the path-traced reference, especially at grazing angles and over the glazing.
- Software ray tracing remains experimental. The shipped reflection path uses planar, screen-space, and baked environment techniques.

## Performance before the interior expansion

Apple M1 Max, Chromium 159.0.8154.6, headless WebGPU High, native 1920 × 1080, with a fixed camera and sphere route. Each run lasted 60 seconds.

| Run | Mean FPS | Median frame | P95 frame | Median CPU | Median sampled GPU | P95 sampled GPU | Median draws |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 60.00 | 16.7 ms | 16.7 ms | 2.00 ms | 3.71 ms | 5.21 ms | 181 |
| 2 | 60.00 | 16.7 ms | 16.7 ms | 2.00 ms | 3.97 ms | 5.11 ms | 181 |
| 3 | 60.00 | 16.7 ms | 16.7 ms | 2.00 ms | 3.78 ms | 5.53 ms | 181 |

Frame times use browser animation timestamps. GPU samples measure the interval between timestamp markers on the render queue. [Raw benchmark](benchmark.json)

### Pass comparison

Each variant ran the first eight seconds of the same route after 45 rendered warm-up frames. First-use shader compilation can stall a setting change. These measurements describe warmed rendering.

| Disabled pass | Median sampled GPU | P95 sampled GPU | Median draws |
| --- | ---: | ---: | ---: |
| None | 4.54 ms | 6.35 ms | 197 |
| planar | 4.06 ms | 5.20 ms | 142 |
| ssr | 3.45 ms | 5.47 ms | 192 |
| ao | 5.04 ms | 6.74 ms | 196 |
| bloom | 4.56 ms | 6.84 ms | 186 |

The planar capture accounted for the largest draw-call difference, while removing screen-space reflections showed the largest drop in median sampled GPU time in these short runs. AO and bloom timings did not separate reliably from run-to-run variation. [Raw pass profile](profile.json)

## Software reflection feasibility

The M1 Max predates Apple's dedicated ray-tracing hardware. The portable WebGPU feature set currently exposes no ray-query feature. The documented `three-mesh-bvh/webgpu` path can pack scene BVHs and expose Three.js TSL compute queries. That makes an isolated one-bounce experiment on a small set of glossy surfaces feasible. The existing 1080p route gives it a direct comparison for timing and disocclusion. Its performance and image quality remain unmeasured in this scene. [Apple GPU architecture](https://www.apple.com/newsroom/2023/10/apple-unveils-m3-m3-pro-and-m3-max-the-most-advanced-chips-for-a-personal-computer/) · [WebGPU features](https://gpuweb.github.io/types/types/GPUFeatureName.html) · [BVH compute API](https://github.com/gkjohnson/three-mesh-bvh/blob/master/WEBGPU_API.md)
