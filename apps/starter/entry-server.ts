import { render } from 'svelte/server'
import Shell from '@/starter/Shell.svelte'

// The native controls are ready in the HTML. Only the walkthrough runs in the browser.
export function renderApp() {
  return render(Shell).body
}
