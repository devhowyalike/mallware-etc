// Storage can be blocked or read-only. The controls retain the current session's values.
export function storedPreference(
  key: string,
  storage: 'localStorage' | 'sessionStorage' = 'localStorage'
) {
  return {
    listen(changed: () => void) {
      let area: Storage
      try {
        area = window[storage]
      } catch {
        return () => {}
      }
      function sync(event: StorageEvent) {
        if ((event.key === key || event.key === null) && event.storageArea === area) changed()
      }
      window.addEventListener('storage', sync)
      return () => window.removeEventListener('storage', sync)
    },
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
