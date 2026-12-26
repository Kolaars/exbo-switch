/** Windows process enumeration through koffi FFI (psapi + kernel32). */
import koffi from 'koffi'

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const MAX_PIDS = 4096

interface ProcApi {
  EnumProcesses: (...args: any[]) => boolean
  OpenProcess: (...args: any[]) => any
  QueryFullProcessImageNameW: (...args: any[]) => boolean
  CloseHandle: (...args: any[]) => boolean
}

let cached: ProcApi | null = null

function api(): ProcApi | null {
  if (process.platform !== 'win32') return null
  if (cached) return cached
  try {
    const psapi = koffi.load('psapi.dll')
    const k32 = koffi.load('kernel32.dll')
    const EnumProcesses = psapi.func(
      'bool __stdcall EnumProcesses(_Out_ uint32_t *lpidProcess, uint32 cb, _Out_ uint32_t *lpcbNeeded)'
    )
    const OpenProcess = k32.func(
      'void * __stdcall OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)'
    )
    const QueryFullProcessImageNameW = k32.func(
      'bool __stdcall QueryFullProcessImageNameW(void *hProcess, uint32 dwFlags, _Out_ void *lpExeName, _Inout_ uint32 *lpdwSize)'
    )
    const CloseHandle = k32.func('bool __stdcall CloseHandle(void *hObject)')
    cached = { EnumProcesses, OpenProcess, QueryFullProcessImageNameW, CloseHandle }
  } catch {
    cached = null
  }
  return cached
}

export function processPath(pid: number): string | null {
  const p = api()
  if (!p) return null
  let handle: any = null
  try {
    handle = p.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
    if (!handle) return null
    const buffer = Buffer.alloc(65536)
    const size = [32768]
    if (p.QueryFullProcessImageNameW(handle, 0, koffi.as(buffer, 'void *'), size)) {
      return buffer.toString('utf16le', 0, size[0] * 2)
    }
    return null
  } catch {
    return null
  } finally {
    if (handle) {
      try {
        p.CloseHandle(handle)
      } catch {
        // ignore
      }
    }
  }
}

export interface ProcessInfo {
  pid: number
  path: string
  name: string
}

/** Enumerate running processes with their full image paths (best effort). */
export function listProcesses(): ProcessInfo[] {
  const p = api()
  if (!p) return []
  try {
    const pids = new Uint32Array(MAX_PIDS)
    const needed = [0]
    const ok = p.EnumProcesses(koffi.as(pids, 'uint32_t *'), pids.byteLength, needed)
    if (!ok) return []
    const count = Math.min(MAX_PIDS, Math.floor(needed[0] / 4))
    const result: ProcessInfo[] = []
    for (let i = 0; i < count; i++) {
      const pid = pids[i]
      if (!pid || pid === process.pid) continue
      const image = processPath(pid)
      if (!image) continue
      const name = image.split(/[\\/]/).pop() || ''
      result.push({ pid, path: image, name })
    }
    return result
  } catch {
    return []
  }
}

export function isProcessRunning(exeName: string): boolean {
  const wanted = exeName.toLowerCase()
  return listProcesses().some((proc) => proc.name.toLowerCase() === wanted)
}
