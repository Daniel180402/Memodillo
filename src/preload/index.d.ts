import type { MemodilloApi } from './index'

declare global {
  interface Window {
    memodillo: MemodilloApi
  }
}
