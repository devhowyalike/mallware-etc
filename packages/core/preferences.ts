// Storage can be blocked or read-only. The controls retain the current session's values.
export function storedPreference(
  key: string,
  storage: 'localStorage' | 'sessionStorage' = 'localStorage'
) {
  return {
    read() {
      try {
        return window[storage].getItem(key)
      } catch {
        return null
      }
    },
    write(value: string) {
      try {
        window[storage].setItem(key, value)
      } catch {
        /* Saving is optional. */
      }
    },
  }
}
