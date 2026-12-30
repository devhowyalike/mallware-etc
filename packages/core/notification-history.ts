import type { NotificationOptions } from '@/core/notifications.js'
import { storedPreference } from '@/core/preferences.js'

export type PromptNotice = {
  kind: string
  key: string
  id: string
  label: string
  question: string
  description?: string
  variant?: string
}

type Variants<Id extends string, V extends string> = {
  variants: readonly V[] | ((id: Id) => readonly V[])
  keyVariants?: readonly V[]
}

type Rule<T extends PromptNotice> = {
  ids: Record<T['id'], unknown>
  targets?: readonly string[]
} & (T extends { variant: infer V extends string }
  ? Variants<T['id'], V>
  : { variants?: never; keyVariants?: never })

export function noticeKey(kind: string, id: string, variant?: string) {
  return variant === undefined ? `${kind}-${id}` : `${kind}-${id}-${variant}`
}

// For prompts with a destination or topic ID and an optional variant. Custom
// notice shapes can supply their own persistence adapter instead.
export function notificationHistory<N extends PromptNotice>(
  key: string,
  rules: { [K in N['kind']]: Rule<Extract<N, { kind: K }>> }
): NonNullable<NotificationOptions<N>['persistence']> {
  return {
    ...storedPreference(key),
    validTarget(kind, id) {
      const { ids, targets } = rules[kind]
      return targets ? targets.includes(id) : Object.hasOwn(ids, id)
    },
    validEntry(value): value is N {
      if (!value || typeof value !== 'object') return false
      const { kind, id, key, label, question, description, variant } = value as Record<
        string,
        unknown
      >
      if (
        typeof kind !== 'string' ||
        !Object.hasOwn(rules, kind) ||
        typeof id !== 'string' ||
        typeof label !== 'string' ||
        typeof question !== 'string' ||
        (description !== undefined && typeof description !== 'string')
      )
        return false
      const rule: { ids: object } & Partial<Variants<string, string>> = rules[kind as N['kind']]
      if (!Object.hasOwn(rule.ids, id)) return false
      if (!rule.variants) return variant === undefined && key === noticeKey(kind, id)
      const variants = typeof rule.variants === 'function' ? rule.variants(id) : rule.variants
      if (typeof variant !== 'string' || !variants.includes(variant)) return false
      return rule.keyVariants
        ? rule.keyVariants.some((v) => key === noticeKey(kind, id, v))
        : key === noticeKey(kind, id, variant)
    },
  }
}
