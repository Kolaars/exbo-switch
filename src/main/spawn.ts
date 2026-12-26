/** Run helper processes without exposing a custom DLL search directory. */
import koffi from 'koffi'

let lockHeld = false

interface KernelDll {
  SetDllDirectoryW: (path: string | null) => boolean
  GetDllDirectoryW: (size: number, buffer: Buffer) => number
}

let cached: KernelDll | null = null

function kernel(): KernelDll | null {
  if (process.platform !== 'win32') return null
  if (cached) return cached
  try {
    const k32 = koffi.load('kernel32.dll')
    const SetDllDirectoryW = k32.func('bool __stdcall SetDllDirectoryW(str16 lpPathName)')
    const GetDllDirectoryW = k32.func('uint32 __stdcall GetDllDirectoryW(uint32 nBufferLength, void *lpBuffer)')
    cached = { SetDllDirectoryW, GetDllDirectoryW }
  } catch {
    cached = null
  }
  return cached
}

/**
 * Drop the current process's custom DLL directory just while a child process
 * is being created, then restore it. In the old PyInstaller build this kept
 * the bundled VCRUNTIME140.dll from being inherited by the game client.
 */
export function withCleanDllSearch<T>(fn: () => T): T {
  const k = kernel()
  if (!k) return fn()
  // Simple re-entrancy guard; Node is single-threaded, synchronous sections
  // cannot interleave.
  if (lockHeld) return fn()
  lockHeld = true
  let previous = ''
  try {
    const buf = Buffer.alloc(32768 * 2)
    const length = k.GetDllDirectoryW(32768, buf)
    if (length > 0) {
      previous = buf.toString('utf16le', 0, Math.max(0, (length - 1) * 2))
      if (previous) k.SetDllDirectoryW(null)
    }
    return fn()
  } finally {
    if (previous) {
      try {
        k.SetDllDirectoryW(previous)
      } catch {
        // ignore
      }
    }
    lockHeld = false
  }
}
