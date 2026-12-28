import { resolve } from 'node:path'

// svelte-package replaces the source alias with relative ESM imports for consumers.
export default { kit: { alias: { '@': resolve('packages') } } }
