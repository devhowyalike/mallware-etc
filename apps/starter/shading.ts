import { MeshLambertMaterial } from 'three'
import { flight, walls } from '@/starter/place.ts'

const float = (n: number) => n.toFixed(4)
const opening = float(walls[1][0])
const partition = float(walls[1][3])

// Darken corners and draw floor tiles from each point's position in the hall.
// This gives the rooms depth without shadow maps, textures or more draw calls.
// The boxes only move and scale, so their normals already face world directions.
const shade = /* glsl */ `
  float corner(float gap) {
    return 1.0 - 0.42 * exp(-max(gap, 0.0) / 0.4);
  }
  float hallShade(vec3 p, vec3 n) {
    // Sample just in front of the surface so a riser meets the tread below it.
    vec3 q = p + n * 0.02;
    float tread = min(floor(-q.z / ${float(flight.tread)}) + 1.0, ${float(flight.steps)});
    float ground = q.z < 0.0 ? tread * ${float(flight.rise)} : 0.0;
    float shade = 1.0;
    if (abs(n.y) < 0.5) shade *= corner(q.y - ground) * corner(4.0 - q.y);
    if (abs(n.x) < 0.5) shade *= corner(5.0 - abs(q.x));
    if (abs(n.z) < 0.5) {
      vec2 wall = max(vec2(${opening} - abs(q.x), abs(q.z) - ${partition}), 0.0);
      shade *= corner(8.0 - abs(q.z)) * corner(length(wall));
    }
    if (n.y > 0.5 && (q.z > 0.0 || tread == ${float(flight.steps)})) {
      vec2 line = abs(fract(p.xz) - 0.5);
      vec2 width = fwidth(p.xz);
      vec2 joint = smoothstep(0.49 - width, vec2(0.49), line);
      shade *= 1.0 - 0.2 * max(joint.x, joint.y);
    }
    return shade;
  }
`

export function hallMaterial() {
  const material = new MeshLambertMaterial()
  material.onBeforeCompile = (shader) => {
    const varyings = 'varying vec3 vHall;\nvarying vec3 vFace;\n'
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vHall = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vFace = normal;`
      )
    shader.fragmentShader =
      varyings +
      shade +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= hallShade(vHall, vFace);`
      )
  }
  return material
}
