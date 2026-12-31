/** Data contracts shared by the Electron main process, preload and renderer. */
import type { RewardKind } from './cosmetics'
import type { CharacterStatView } from './stats'

export type { CharacterStatView } from './stats'

export const APP_NAME = 'ExboSwitch'
export const APP_DISPLAY_NAME = 'EXBO Switch'
export const APP_VERSION = '1.3.1'

export type LogLevel = 'info' | 'ok' | 'warn' | 'error'

/** Which launch flow currently holds the busy flag. */
export type BusyAction = '' | 'exbo' | 'steam'

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

/** Current state of the GitHub Releases auto-updater (renderer-safe). */
export interface UpdateView {
  status: UpdateStatus
  currentVersion: string
  latestVersion: string
  releaseName: string
  releaseUrl: string
  publishedAt: string
  notes: string
  assetName: string
  assetSize: number
  downloadedBytes: number
  totalBytes: number
  error: string
  /** Unix time (ms) of the last successful check; 0 when never checked. */
  lastCheckedAt: number
  skipped: boolean
  autoCheck: boolean
  /** In-place replacement is supported (packaged portable build). */
  installSupported: boolean
  /** Release has ExboSwitch.exe with an https URL and SHA-256 digest. */
  downloadAvailable: boolean
}

export type ExternalLinkKind = 'site' | 'github' | 'releases' | 'latest' | 'issues'

export interface CustomBackground {
  id: string
  name: string
  added_at: string
  width: number
  height: number
  bytes: number
  suggested_dim: number
}

export interface CosmeticState {
  unlocked: string[]
  frame: string
  title: string
}

export type CalendarPhase = 'before' | 'active' | 'ended'
export type CalendarDayStatus = 'locked' | 'available' | 'claimed'

export interface CalendarServerNow {
  iso: string
  unix_ms: number
  date_msk: string
  time_msk: string
}

export interface CalendarDayView {
  day: number
  reward_id: string
  kind: RewardKind
  title: string
  status: CalendarDayStatus
  claimed_at: string | null
}

export interface CalendarMilestoneView {
  threshold: number
  reward_id: string
  kind: RewardKind
  title: string
  achieved: boolean
  achieved_at: string | null
}

export interface RewardsSteamView {
  linked: boolean
  steam_id: string | null
}

/** Validated payload of GET /v1/calendar returned by the rewards Worker. */
export interface RewardsCalendar {
  event_year: number
  phase: CalendarPhase
  now: CalendarServerNow
  progress: {
    claimed: number
    total: number
  }
  days: CalendarDayView[]
  milestones: CalendarMilestoneView[]
  steam: RewardsSteamView
  unlocked: string[]
}

export interface RewardsState {
  calendar: RewardsCalendar | null
  syncedAt: number
  stale: boolean
  offline: boolean
  syncing: boolean
  claimingDay: number | null
  applyingId: string
  linkingSteam: boolean
  error: string
  availableDay: number | null
}

export interface BackgroundSource {
  name: string
  bytes: Uint8Array
}

export interface SaveBackgroundInput {
  name: string
  bytes: Uint8Array
  suggested_dim: number
}

export interface Config {
  game_root: string
  launcher_root: string
  endpoint: string
  memory_mb: number
  hwid: string
  install_id: string
  server_id: string
  close_running_on_switch: boolean
  allow_multiple_instances: boolean
  auto_refresh_on_start: boolean
  confirm_before_close: boolean
  auto_switch_steam: boolean
  theme: string
  background: string
  custom_backgrounds: CustomBackground[]
  bg_dim: number
  bg_blur: number
  bg_muted: boolean
  glass_panels: boolean
  snow_effect: string
  last_profile: string
  first_run_done: boolean
  stalzone_token: string
  emission_region: string
  emission_enabled: boolean
  emission_notify: boolean
  storm_region: string
  storm_enabled: boolean
  storm_notify: boolean
  auto_check_updates: boolean
  skipped_update_version: string
}

/** Internal profile shape. Mirrors profiles.dat JSON field-for-field. */
export interface Profile {
  login: string
  session: string
  display_login: string
  password: string
  remember_password: boolean
  email_hint: string
  license_accepted: boolean
  steam_id: string
  steam_account: string
  steam_persona: string
  note: string
  added_at: string
  last_used: string
}

export type PaletteColor = string

export interface ProfileStatusView {
  text: string
  color: PaletteColor
  bg: PaletteColor
}

/** Profile data safe to expose to the renderer (no session/password). */
export interface ProfileView {
  login: string
  display_login: string
  name: string
  initials: string
  email_hint: string
  license_accepted: boolean
  steam_id: string
  steam_account: string
  steam_persona: string
  note: string
  added_at: string
  last_used: string
  remember_password: boolean
  has_password: boolean
  session_present: boolean
  status: ProfileStatusView
  checking: boolean
  last_error: string
  running: boolean
  selected: boolean
  /** Detail-panel meta line pieces (already formatted). */
  meta: string[]
  /** Detail-panel hint text and colour. */
  hint: string
  hintColor: string
}

export interface EmissionView {
  stateText: string
  stateColor: string
  detailText: string
  detailColor: string
  updatedText: string
  updatedColor: string
  barBg: string
  barBorder: string
  tooltip: string
}

export interface StormView {
  stateText: string
  stateColor: string
  detailText: string
  detailColor: string
  updatedText: string
  updatedColor: string
  barBg: string
  barBorder: string
  tooltip: string
}

export interface ChipView {
  text: string
  color: string
  ok: boolean
}

/** Clan information returned by GET /{region}/clan/{id}/info. */
export interface StalzoneClanInfo {
  id: string
  name: string
  tag: string
  level: number | null
  levelPoints: number | null
  registrationTime: string
  alliance: string
  description: string
  leader: string
  memberCount: number | null
}

export interface ClanMemberView {
  name: string
  rank: string
  joinTime: string
}

/** Embedded clan block of a character profile, optionally enriched. */
export interface CharacterClanView extends StalzoneClanInfo {
  memberRank: string
  memberJoinTime: string
  members: ClanMemberView[]
  membersLoaded: boolean
  membersError: string
}

export interface CharacterProfileView {
  region: string
  username: string
  uuid: string
  status: string
  alliance: string
  lastLogin: string
  displayedAchievements: string[]
  clan: CharacterClanView | null
  stats: CharacterStatView[]
  /** Non-fatal problems while loading clan details or member lists. */
  warnings: string[]
}

/** One character owned by the user, from GET /{region}/characters. */
export interface CharacterSummary {
  id: string
  uuid: string
  name: string
  clanName: string
  clanTag: string
  createdTime: string
}

export interface StalzoneCharactersResult {
  region: string
  characters: CharacterSummary[]
}

export interface LogEntry {
  id: number
  time: string
  level: LogLevel
  prefix: string
  message: string
}

export interface SteamAccount {
  steamid: string
  account_name: string
  persona_name: string
  auto_login: boolean
  most_recent: boolean
  timestamp: number
  remember_password: boolean
}

export interface SteamChipView {
  text: string
  color: string
}

/** Renderer-safe config: the STALZONE token itself is never sent to the UI. */
export type ConfigView = Omit<Config, 'stalzone_token'> & { has_stalzone_token: boolean }

export interface AppSnapshot {
  version: string
  config: ConfigView
  install: { root: string } | null
  profiles: ProfileView[]
  selectedLogin: string
  busy: boolean
  busyAction: BusyAction
  runningPid: number | null
  runningLogin: string
  runningViaSteam: boolean
  statusText: string
  statusColor: string
  logs: LogEntry[]
  emission: EmissionView
  storm: StormView
  chips: {
    game: ChipView
    hwid: ChipView
    steam: ChipView
  }
  endpointLabel: string
  storeError: string
  update: UpdateView
  steam: SteamDialogState
  runningSteamId: string
  busySteamId: string
  cosmetics: CosmeticState
  rewards: RewardsState
}

export interface SteamAccountView extends SteamAccount {
  label: string
  display_name: string
  initials: string
}

export interface SteamChoice {
  value: string
  label: string
  account: SteamAccount | null
}

export interface SteamDialogState {
  available: boolean
  accounts: SteamAccountView[]
  activeId: string
  running: boolean
}

export interface CurrentExboInfo {
  ok: boolean
  login?: string
  sessionShort?: string
  exists?: boolean
  error?: string
}

export interface SettingsInput {
  game_root: string
  launcher_root: string
  endpoint: string
  memory_mb: number
  auto_refresh_on_start: boolean
  allow_multiple_instances: boolean
  confirm_before_close: boolean
  auto_switch_steam: boolean
  stalzone_token?: string
  clear_stalzone_token?: boolean
  emission_region: string
  emission_enabled: boolean
  emission_notify: boolean
  storm_region: string
  storm_enabled: boolean
  storm_notify: boolean
  auto_check_updates: boolean
  theme: string
  background: string
  bg_dim: number
  bg_blur: number
  bg_muted: boolean
  glass_panels: boolean
  snow_effect: string
  frame: string
  title: string
}

export interface AddPasswordInput {
  login: string
  password: string
  remember: boolean
  steamId?: string
}

export interface AddSessionInput {
  login: string
  session: string
  steamId?: string
}

export interface EditProfileInput {
  login: string
  password: string
  remember: boolean
  steamId: string
}

export interface HwidResult {
  value: string
}

export interface SteamLinkResult {
  message: string
}

export interface IpcOk<T> {
  ok: true
  value: T
}

export interface IpcFail {
  ok: false
  error: string
}

export type IpcResult<T> = IpcOk<T> | IpcFail

/** API exposed by the preload script on window.exboswitch. */
export type ShortcutName = 'refresh'

export interface ExboSwitchApi {
  getSnapshot(): Promise<AppSnapshot>
  onState(callback: (snapshot: AppSnapshot) => void): () => void
  onShortcut(callback: (name: ShortcutName) => void): () => void

  windowMinimize(): Promise<void>
  windowToggleMaximize(): Promise<boolean>
  windowClose(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  onWindowMaximized(callback: (maximized: boolean) => void): () => void

  selectProfile(login: string): Promise<void>
  refreshSelected(): Promise<void>
  refreshProfile(login: string): Promise<void>
  playSelected(): Promise<void>
  playProfile(login: string): Promise<void>
  playViaSteam(login: string): Promise<void>
  playSteamAccount(steamid: string): Promise<void>
  stopGame(): Promise<void>
  importCurrentAccount(): Promise<void>
  clearLog(): Promise<void>

  getCurrentExboInfo(): Promise<CurrentExboInfo>
  addAccountWithPassword(input: AddPasswordInput): Promise<void>
  addAccountWithSession(input: AddSessionInput): Promise<void>
  addCurrentAccount(steamId?: string): Promise<void>
  editProfile(input: EditProfileInput): Promise<void>
  removeProfile(login: string): Promise<boolean>

  getSteamChoices(profileLogin?: string): Promise<SteamChoice[]>
  getSteamDialogState(): Promise<SteamDialogState>
  steamSwitch(steamid: string): Promise<void>
  steamPrepareLogin(): Promise<void>
  steamOpenMain(): Promise<void>
  steamLink(login: string, steamid: string | null): Promise<SteamLinkResult>

  saveSettings(input: SettingsInput): Promise<void>
  pickBackgroundImage(): Promise<BackgroundSource | null>
  saveBackground(input: SaveBackgroundInput): Promise<CustomBackground[]>
  deleteBackground(id: string): Promise<CustomBackground[]>
  getBackgroundImage(id: string): Promise<Uint8Array>
  pickDirectory(title: string, initial: string): Promise<string | null>
  detectGameFolder(): Promise<string | null>
  recomputeHwid(): Promise<HwidResult>
  refreshEmission(): Promise<{ openSettings: boolean }>
  refreshStorm(): Promise<{ openSettings: boolean }>
  getStalzoneCharacters(): Promise<StalzoneCharactersResult>
  getStalzoneProfile(query: string): Promise<CharacterProfileView>

  checkForUpdates(): Promise<UpdateView>
  downloadUpdate(): Promise<UpdateView>
  installUpdate(): Promise<void>
  skipUpdate(): Promise<UpdateView>
  openLink(kind: ExternalLinkKind): Promise<void>

  rewardsGetState(): Promise<RewardsState>
  rewardsSync(): Promise<RewardsState>
  rewardsClaim(day: number): Promise<RewardsState>
  rewardsApply(rewardId: string): Promise<RewardsState>
  rewardsLinkSteam(): Promise<RewardsState>
}
