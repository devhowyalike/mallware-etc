// Only rewrite the literal portions of GLSL templates. Expressions can
// contain arbitrary JS, including nested templates and URLs.
export async function compactShaders(source: string) {
  const ts = await import('typescript')
  const file = ts.createSourceFile('shaders.ts', source, ts.ScriptTarget.Latest)
  let result = ''
  let cursor = 0
  function visit(node: import('typescript').Node) {
    if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parts = ts.isTemplateExpression(node)
        ? [node.head, ...node.templateSpans.map((span) => span.literal)]
        : [node]
      if (
        parts.some((part) => part.text.includes('void main(')) ||
        source.slice(node.pos, node.getStart(file)).includes('/* glsl */')
      ) {
        for (const part of parts) {
          const start = part.getStart(file)
          // Preserve line breaks for preprocessor directives, including
          // Three's #include, and whitespace adjoining interpolated values.
          result +=
            source.slice(cursor, start) +
            source
              .slice(start, part.end)
              .replace(/\/\/[^\r\n]*/g, '')
              .replace(/[ \t]*\r?\n[ \t]*/g, '\n')
              .replace(/\n+/g, '\n')
          cursor = part.end
        }
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return result + source.slice(cursor)
}

export const shaders = {
  name: 'compact-shaders',
  apply: 'build' as const,
  enforce: 'pre' as const,
  transform(source: string, id: string) {
    if (
      id.endsWith('.ts') &&
      id.includes('/src/') &&
      (source.includes('void main(') || source.includes('/* glsl */'))
    ) {
      return compactShaders(source)
    }
  },
}
