/** Windows registry helper backed by koffi FFI (no PowerShell, no winreg). */
import koffi from 'koffi'

export type RegHive = 'HKCU' | 'HKLM'

const HKCU = 0xffffffff80000001n
const HKLM = 0xffffffff80000002n
const RRF_RT_REG_SZ = 0x00000002
const RRF_RT_REG_EXPAND_SZ = 0x00000004
const RRF_RT_REG_DWORD = 0x00000010
const KEY_SET_VALUE = 0x0002
const REG_SZ = 1
const REG_DWORD = 4

interface RegApi {
  RegGetValueW: (...args: any[]) => number
  RegSetKeyValueW: (...args: any[]) => number
  RegDeleteKeyValueW: (...args: any[]) => number
  RegCreateKeyExW: (...args: any[]) => number
  RegSetValueExW: (...args: any[]) => number
  RegCloseKey: (...args: any[]) => number
  HKEY: any
}

let cached: RegApi | null = null

function hiveValue(hive: RegHive): bigint {
  return hive === 'HKCU' ? HKCU : HKLM
}

function api(): RegApi {
  if (cached) return cached
  if (process.platform !== 'win32') {
    throw new Error('Registry access is only available on Windows')
  }
  const advapi = koffi.load('advapi32.dll')
  const HKEY = koffi.pointer('ExboSwitchHKEY', koffi.opaque())
  const RegGetValueW = advapi.func(
    'int32 __stdcall RegGetValueW(uintptr_t hkey, str16 lpSubKey, str16 lpValue, uint32 dwFlags, _Out_ uint32 *pdwType, void *pvData, _Inout_ uint32 *pcbData)'
  )
  const RegSetKeyValueW = advapi.func(
    'int32 __stdcall RegSetKeyValueW(uintptr_t hkey, str16 lpSubKey, str16 lpValueName, uint32 dwType, void *lpData, uint32 cbData)'
  )
  const RegDeleteKeyValueW = advapi.func(
    'int32 __stdcall RegDeleteKeyValueW(uintptr_t hkey, str16 lpSubKey, str16 lpValueName)'
  )
  const RegCreateKeyExW = advapi.func(
    'int32 __stdcall RegCreateKeyExW(uintptr_t hKey, str16 lpSubKey, uint32 Reserved, str16 lpClass, uint32 dwOptions, uint32 samDesired, void *lpSecurityAttributes, _Out_ ExboSwitchHKEY *phkResult, _Out_ uint32 *lpdwDisposition)'
  )
  const RegSetValueExW = advapi.func(
    'int32 __stdcall RegSetValueExW(ExboSwitchHKEY hKey, str16 lpValueName, uint32 Reserved, uint32 dwType, void *lpData, uint32 cbData)'
  )
  const RegCloseKey = advapi.func('int32 __stdcall RegCloseKey(ExboSwitchHKEY hKey)')
  cached = {
    RegGetValueW,
    RegSetKeyValueW,
    RegDeleteKeyValueW,
    RegCreateKeyExW,
    RegSetValueExW,
    RegCloseKey,
    HKEY
  }
  return cached
}

function readRaw(hive: RegHive, subKey: string, valueName: string, flags: number): { type: number; buffer: Buffer } | null {
  try {
    const reg = api()
    const type = [0]
    const size = [4096]
    const buffer = Buffer.alloc(4096)
    const rc = reg.RegGetValueW(hiveValue(hive), subKey, valueName, flags, type, buffer, size)
    if (rc !== 0) return null
    return { type: type[0], buffer }
  } catch {
    return null
  }
}

/** Read a REG_SZ / REG_EXPAND_SZ value. Returns null if missing or wrong type. */
export function readRegistryString(subKey: string, valueName: string, hive: RegHive = 'HKCU'): string | null {
  const result = readRaw(hive, subKey, valueName, RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ)
  if (!result) return null
  if (result.type !== 1 && result.type !== 2) return null
  const raw = result.buffer.toString('utf16le')
  const nul = raw.indexOf('\u0000')
  return nul >= 0 ? raw.slice(0, nul) : raw
}

/** Read a REG_DWORD value. Returns null if missing or wrong type. */
export function readRegistryDword(subKey: string, valueName: string, hive: RegHive = 'HKCU'): number | null {
  const result = readRaw(hive, subKey, valueName, RRF_RT_REG_DWORD)
  if (!result) return null
  if (result.type !== 4) return null
  return result.buffer.readUInt32LE(0)
}

function writeWithCreate(hive: RegHive, subKey: string, valueName: string, type: number, data: Buffer): boolean {
  try {
    const reg = api()
    const hkeyOut: any[] = [null]
    const disposition = [0]
    const rc = reg.RegCreateKeyExW(
      hiveValue(hive),
      subKey,
      0,
      null,
      0,
      KEY_SET_VALUE,
      null,
      hkeyOut,
      disposition
    )
    if (rc !== 0 || !hkeyOut[0]) return false
    try {
      const setRc = reg.RegSetValueExW(hkeyOut[0], valueName, 0, type, data, data.length)
      return setRc === 0
    } finally {
      reg.RegCloseKey(hkeyOut[0])
    }
  } catch {
    return false
  }
}

function setValue(hive: RegHive, subKey: string, valueName: string, type: number, data: Buffer): boolean {
  try {
    const reg = api()
    const rc = reg.RegSetKeyValueW(hiveValue(hive), subKey, valueName, type, data, data.length)
    if (rc === 0) return true
  } catch {
    // Fall through to RegCreateKeyExW.
  }
  return writeWithCreate(hive, subKey, valueName, type, data)
}

export function writeRegistryString(
  subKey: string,
  valueName: string,
  value: string,
  hive: RegHive = 'HKCU'
): boolean {
  const buffer = Buffer.from(`${value}\u0000`, 'utf16le')
  return setValue(hive, subKey, valueName, REG_SZ, buffer)
}

export function writeRegistryDword(
  subKey: string,
  valueName: string,
  value: number,
  hive: RegHive = 'HKCU'
): boolean {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return setValue(hive, subKey, valueName, REG_DWORD, buffer)
}

/** Delete a single value. Missing values are treated as success. */
export function deleteRegistryValue(subKey: string, valueName: string, hive: RegHive = 'HKCU'): boolean {
  try {
    const reg = api()
    const rc = reg.RegDeleteKeyValueW(hiveValue(hive), subKey, valueName)
    return rc === 0 || rc === 2
  } catch {
    return false
  }
}
