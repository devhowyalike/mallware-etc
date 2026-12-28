import { fileURLToPath } from 'node:url'

export const sourceAlias = {
  '@/starter': fileURLToPath(new URL('../apps/starter', import.meta.url)),
  '@': fileURLToPath(new URL('../packages', import.meta.url)),
}
