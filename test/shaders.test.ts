import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compactShaders } from '@/build'

test('compact shader literals preserve directives, substitutions and ordinary text', async () => {
  const expression = `\${items.map(x => \`https://host/\${x}\`).join(", ")}`
  const code = [
    'const title = `  // untouched`',
    'const shader = `',
    '  void main() { // lighting',
    '    #ifdef USE_INSTANCING',
    `      vec3 c = \${tint} * \${gain};`,
    '      // Remove this line.',
    '    #endif',
    '    #include <colorspace_fragment>',
    '  }`',
    'const part = /* glsl */ `',
    '  vec2 p = ' + expression + '; // location',
    '`',
  ].join('\n')
  assert.equal(
    await compactShaders(code),
    [
      'const title = `  // untouched`',
      'const shader = `',
      'void main() {',
      '#ifdef USE_INSTANCING',
      `vec3 c = \${tint} * \${gain};`,
      '#endif',
      '#include <colorspace_fragment>',
      '}`',
      'const part = /* glsl */ `',
      'vec2 p = ' + expression + ';',
      '`',
    ].join('\n')
  )
})
