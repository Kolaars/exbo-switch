/** Windows desktop notifications (toasts) without third-party packages. */
import { spawn } from 'node:child_process'

const PS_SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml(@'
__XML__
'@)
$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
$ids = @(
    'EXBO Switch',
    '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
)
$shown = $false
foreach ($id in $ids) {
    try {
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show($toast)
        $shown = $true
        break
    } catch { }
}
if (-not $shown) { exit 1 }`.trim()

function xmlEscape(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function buildToastXml(title: string, message: string, sound: boolean): string {
  const audio = sound
    ? '<audio src="ms-winsoundevent:Notification.Default"/>'
    : '<audio silent="true"/>'
  return (
    '<toast duration="long">' +
    '<visual><binding template="ToastGeneric">' +
    `<text>${xmlEscape(title)}</text>` +
    `<text>${xmlEscape(message)}</text>` +
    '</binding></visual>' +
    `${audio}` +
    '</toast>'
  )
}

/** Fallback beep used when PowerShell toast delivery fails. */
export function messageBeep(): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const koffi = require('koffi') as typeof import('koffi')
    const user32 = koffi.load('user32.dll')
    const MessageBeep = user32.func('bool __stdcall MessageBeep(uint32 uType)')
    MessageBeep(0x30) // MB_ICONEXCLAMATION
  } catch {
    // Notifications must never break the launcher.
  }
}

/** Show a Windows toast notification. Never throws. */
export async function toast(title: string, message: string, opts: { sound?: boolean } = {}): Promise<boolean> {
  const sound = opts.sound ?? true
  if (process.platform !== 'win32') return false
  try {
    const script = PS_SCRIPT.replace('__XML__', buildToastXml(title, message, sound))
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const code = await new Promise<number>((resolve) => {
      try {
        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
          { windowsHide: true, stdio: 'ignore' }
        )
        const timer = setTimeout(() => {
          try {
            child.kill()
          } catch {
            /* ignore */
          }
          resolve(-1)
        }, 15000)
        child.on('error', () => {
          clearTimeout(timer)
          resolve(-1)
        })
        child.on('close', (exitCode) => {
          clearTimeout(timer)
          resolve(exitCode ?? -1)
        })
      } catch {
        resolve(-1)
      }
    })
    if (code === 0) return true
    if (sound) messageBeep()
    return false
  } catch {
    return false
  }
}
