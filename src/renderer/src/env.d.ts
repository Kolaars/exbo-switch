/// <reference types="vite/client" />
import type { ExboSwitchApi } from '../../shared/types'

declare global {
  interface Window {
    exboswitch: ExboSwitchApi
  }
}

export {}
