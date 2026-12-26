/** Windows DPAPI helpers backed by koffi FFI.
 *
 * The profile store contains session tokens and (optionally) passwords. It is
 * encrypted with CryptProtectData so only the current Windows user can decrypt
 * it. Wire format is bit-for-bit compatible with the Python launcher.
 */
import koffi from 'koffi'
import { DpapiError } from './errors'

const CRYPTPROTECT_UI_FORBIDDEN = 0x01

interface DpapiApi {
  CryptProtectData: (...args: any[]) => boolean
  CryptUnprotectData: (...args: any[]) => boolean
  LocalFree: (...args: any[]) => any
}

let cached: DpapiApi | null = null
let blobType: any = null

function api(): DpapiApi {
  if (cached) return cached
  if (process.platform !== 'win32') {
    throw new DpapiError('DPAPI is only available on Windows')
  }
  const crypt32 = koffi.load('crypt32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  blobType = koffi.struct('ExboSwitchDataBlob', {
    cbData: 'uint32',
    pbData: 'void *'
  })
  const CryptProtectData = crypt32.func(
    'bool __stdcall CryptProtectData(ExboSwitchDataBlob *pDataIn, str16 szDataDescr, ExboSwitchDataBlob *pOptionalEntropy, void *pvReserved, void *pPromptStruct, uint32 dwFlags, _Out_ ExboSwitchDataBlob *pDataOut)'
  )
  const CryptUnprotectData = crypt32.func(
    'bool __stdcall CryptUnprotectData(ExboSwitchDataBlob *pDataIn, _Out_ void **ppszDataDescr, ExboSwitchDataBlob *pOptionalEntropy, void *pvReserved, void *pPromptStruct, uint32 dwFlags, _Out_ ExboSwitchDataBlob *pDataOut)'
  )
  const LocalFree = kernel32.func('void * __stdcall LocalFree(void *hMem)')
  cached = { CryptProtectData, CryptUnprotectData, LocalFree }
  return cached
}

function makeInputBlob(data: Uint8Array): { blob: any; buffer: Buffer } {
  // Copy into our own Buffer so koffi can pin it for the duration of the call.
  const buffer = Buffer.from(data)
  const blob = { cbData: buffer.length, pbData: koffi.as(buffer, 'void *') }
  return { blob, buffer }
}

function readOutputBlob(out: any, localFree: (...args: any[]) => any): Buffer {
  try {
    if (!out.pbData || !out.cbData) return Buffer.alloc(0)
    const decoded = koffi.decode(out.pbData, 'uint8_t', out.cbData)
    return Buffer.from(decoded)
  } finally {
    if (out.pbData) {
      try {
        localFree(out.pbData)
      } catch {
        // ignore
      }
    }
  }
}

export function protect(data: Uint8Array, description = 'ExboSwitch profiles'): Buffer {
  const dpapi = api()
  const input = makeInputBlob(data)
  const out: any = {}
  const ok = dpapi.CryptProtectData(
    input.blob,
    description,
    null,
    null,
    null,
    CRYPTPROTECT_UI_FORBIDDEN,
    out
  )
  if (!ok) {
    throw new DpapiError(`CryptProtectData failed: ${koffi.errno()}`)
  }
  return readOutputBlob(out, dpapi.LocalFree)
}

export function unprotect(data: Uint8Array): Buffer {
  const dpapi = api()
  const input = makeInputBlob(data)
  const out: any = {}
  const description: any[] = [null]
  const ok = dpapi.CryptUnprotectData(
    input.blob,
    description,
    null,
    null,
    null,
    CRYPTPROTECT_UI_FORBIDDEN,
    out
  )
  if (!ok) {
    throw new DpapiError(`CryptUnprotectData failed: ${koffi.errno()}`)
  }
  try {
    return readOutputBlob(out, dpapi.LocalFree)
  } finally {
    if (description[0]) {
      try {
        dpapi.LocalFree(description[0])
      } catch {
        // ignore
      }
    }
  }
}

/** Exposed for tests / diagnostics. */
export function isDpapiAvailable(): boolean {
  return process.platform === 'win32'
}
