/** Allowed EXBO auth endpoints: only official STALZONE launchers over HTTPS. */
export const DEFAULT_ENDPOINT = 'https://launcher.stalcraft.net'
export const ALLOWED_ENDPOINTS = [
  DEFAULT_ENDPOINT,
  'https://launcher.stalcraftx.ru'
] as const

const ALLOWED_ENDPOINT_HOSTS = new Set(['launcher.stalcraft.net', 'launcher.stalcraftx.ru'])

export function normalizeEndpoint(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password || url.port) return null
  if (!ALLOWED_ENDPOINT_HOSTS.has(url.hostname.toLowerCase())) return null
  if (url.pathname !== '/' || url.search || url.hash) return null
  return url.origin
}
