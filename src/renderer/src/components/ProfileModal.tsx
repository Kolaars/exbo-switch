import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { STAT_CATEGORIES } from '../../../shared/stats'
import {
  allianceColor,
  allianceLabel,
  formatDateValue,
  isNoAlliance,
  rankLabel,
  statusLabel,
  statusTone
} from '../../../shared/profile'
import type {
  CharacterClanView,
  CharacterProfileView,
  CharacterSummary,
  Config
} from '../../../shared/types'
import { Icon, Modal } from './ui'

function errorText(exc: unknown): string {
  if (exc instanceof Error && exc.message) return exc.message
  const text = String(exc ?? '')
  return text || 'Неизвестная ошибка'
}

function useMounted(): React.MutableRefObject<boolean> {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100
  const mod10 = mod100 % 10
  if (mod100 >= 11 && mod100 <= 14) return many
  if (mod10 === 1) return one
  if (mod10 >= 2 && mod10 <= 4) return few
  return many
}

function groupNumber(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function characterTarget(character: CharacterSummary): string {
  return character.uuid || character.id || character.name
}

function formatProfileDate(value: string, dateOnly = false): string {
  if (!value) return ''
  return formatDateValue(value, dateOnly ? { time: false } : {}) ?? value
}

function allianceStyle(value: string): React.CSSProperties {
  const color = allianceColor(value)
  return {
    color,
    borderColor: `${color}59`,
    background: `${color}1a`
  }
}

const HIGHLIGHT_STAT_IDS = ['pla-tim', 'dun-pas', 'ach-gai', 'que-fin']

function ClanSection({ clan }: { clan: CharacterClanView }): React.JSX.Element {
  const [membersOpen, setMembersOpen] = useState(
    clan.membersLoaded && clan.members.length > 0 && clan.members.length <= 15
  )

  useEffect(() => {
    setMembersOpen(clan.membersLoaded && clan.members.length > 0 && clan.members.length <= 15)
  }, [clan.id, clan.membersLoaded, clan.members.length])

  const registered = formatProfileDate(clan.registrationTime, true)
  const joined = formatProfileDate(clan.memberJoinTime, true)
  const role = rankLabel(clan.memberRank)
  const memberCount = clan.memberCount ?? (clan.membersLoaded ? clan.members.length : null)
  const facts: Array<{ label: string; value: string }> = []
  if (clan.leader) facts.push({ label: 'Лидер', value: clan.leader })
  if (memberCount !== null) {
    facts.push({
      label: 'Участников',
      value: `${groupNumber(memberCount)} ${plural(memberCount, 'участник', 'участника', 'участников')}`
    })
  }
  if (registered) facts.push({ label: 'Создан', value: registered })
  if (role) facts.push({ label: 'Ваша роль', value: role })
  if (joined) facts.push({ label: 'Вы в клане с', value: joined })
  if (clan.level !== null) {
    const points = clan.levelPoints !== null ? ` · ${groupNumber(clan.levelPoints)} очк.` : ''
    facts.unshift({ label: 'Уровень', value: `${clan.level}${points}` })
  }

  return (
    <section className="profile-card profile-clan">
      <div className="clan-head">
        <div className="clan-tag">{clan.tag ? `[${clan.tag}]` : 'КЛАН'}</div>
        <div className="clan-head-main">
          <div className="clan-name">{clan.name || 'Клан без названия'}</div>
          <div className="clan-sub">
            {!isNoAlliance(clan.alliance) ? (
              <span className="profile-pill" style={allianceStyle(clan.alliance)}>
                {allianceLabel(clan.alliance)}
              </span>
            ) : null}
            {role ? <span className="clan-role">{role}</span> : null}
          </div>
        </div>
      </div>

      {clan.description ? <p className="clan-desc">{clan.description}</p> : null}

      {facts.length ? (
        <div className="clan-facts">
          {facts.map((fact) => (
            <div className="clan-fact" key={fact.label}>
              <div className="clan-fact-label">{fact.label}</div>
              <div className="clan-fact-value">{fact.value}</div>
            </div>
          ))}
        </div>
      ) : null}

      {clan.membersError ? (
        <div className="clan-members-note clan-members-error">
          <Icon name="info" size={13} />
          <span>Участники недоступны: {clan.membersError}</span>
        </div>
      ) : clan.membersLoaded ? (
        clan.members.length ? (
          <details
            className="clan-members"
            open={membersOpen}
            onToggle={(event) => setMembersOpen(event.currentTarget.open)}
          >
            <summary className="clan-members-summary">
              <span>Участники клана</span>
              <span className="clan-members-count">{clan.members.length}</span>
              <span className="clan-members-caret" aria-hidden="true">
                <Icon name="chevronDown" size={13} />
              </span>
            </summary>
            <div className="clan-members-list">
              {clan.members.map((member, index) => {
                const memberJoined = formatProfileDate(member.joinTime, true)
                return (
                  <div className="clan-member" key={`${member.name}-${index}`}>
                    <span className="clan-member-rank">{rankLabel(member.rank) || '—'}</span>
                    <span className="clan-member-name" title={member.name}>
                      {member.name}
                    </span>
                    <span className="clan-member-date">{memberJoined}</span>
                  </div>
                )
              })}
            </div>
          </details>
        ) : (
          <div className="clan-members-note">Список участников пуст.</div>
        )
      ) : (
        <div className="clan-members-note">Список участников не загружен.</div>
      )}
    </section>
  )
}

function ProfileHero({ profile }: { profile: CharacterProfileView }): React.JSX.Element {
  const initial = (profile.username || '?').trim().charAt(0).toUpperCase() || '?'
  const tone = statusTone(profile.status)
  const lastLogin = formatProfileDate(profile.lastLogin)
  const highlights = HIGHLIGHT_STAT_IDS.map((id) =>
    profile.stats.find((stat) => stat.id.toLowerCase() === id)
  ).filter((stat): stat is NonNullable<typeof stat> => Boolean(stat))
  const achievements = profile.displayedAchievements

  return (
    <section className="profile-card profile-hero">
      <div className="profile-identity">
        <div className="profile-avatar" aria-hidden="true">
          {initial}
        </div>
        <div className="profile-identity-main">
          <div className="profile-name-row">
            <div className="profile-name">{profile.username || 'Без имени'}</div>
            <span className={`profile-status profile-status-${tone}`}>
              <span className="profile-status-dot" />
              {statusLabel(profile.status)}
            </span>
            <span className="profile-pill" style={allianceStyle(profile.alliance)}>
              {allianceLabel(profile.alliance)}
            </span>
          </div>
          <div className="profile-meta">
            <span className="profile-meta-item" title="Регион">
              <Icon name="info" size={11} />
              {profile.region.toUpperCase()}
            </span>
            {profile.uuid ? (
              <span className="profile-uuid" title="UUID персонажа">
                UUID: {profile.uuid}
              </span>
            ) : null}
            {lastLogin ? <span className="profile-meta-item">Последний вход: {lastLogin}</span> : null}
          </div>
          {achievements.length ? (
            <div className="profile-achievements">
              <span className="profile-achievements-label">Витрина достижений:</span>
              {achievements.slice(0, 12).map((id) => (
                <span className="profile-ach-chip" key={id} title={id}>
                  {id}
                </span>
              ))}
              {achievements.length > 12 ? (
                <span className="profile-ach-more">+{achievements.length - 12}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {highlights.length ? (
        <div className="profile-highlights">
          {highlights.map((stat) => (
            <div className="profile-highlight" key={stat.id}>
              <div className="profile-highlight-value">{stat.value}</div>
              <div className="profile-highlight-label">{stat.name}</div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function ProfileModal({
  config,
  onClose,
  onOpenSettings
}: {
  config: Config
  onClose: () => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const token = String(config.stalzone_token || '').trim()
  const region = String(config.emission_region || 'ru').trim().toLowerCase() || 'ru'

  const [query, setQuery] = useState('')
  const [lookupQuery, setLookupQuery] = useState('')
  const [characters, setCharacters] = useState<CharacterSummary[]>([])
  const [charactersState, setCharactersState] = useState<'idle' | 'loading' | 'done' | 'error'>(
    'idle'
  )
  const [charactersError, setCharactersError] = useState('')
  const [profile, setProfile] = useState<CharacterProfileView | null>(null)
  const [profileState, setProfileState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [profileError, setProfileError] = useState('')
  const [statFilter, setStatFilter] = useState('')

  const listReqRef = useRef(0)
  const profileReqRef = useRef(0)
  const autoLoadedRef = useRef(false)

  const loadProfile = useCallback(
    async (target: string): Promise<void> => {
      const value = target.trim()
      if (!value) return
      const req = ++profileReqRef.current
      setLookupQuery(value)
      setProfile(null)
      setProfileError('')
      setProfileState('loading')
      setStatFilter('')
      try {
        const result = await window.exboswitch.getStalzoneProfile(value)
        if (!mounted.current || req !== profileReqRef.current) return
        setProfile(result)
        setProfileState('done')
      } catch (exc) {
        if (!mounted.current || req !== profileReqRef.current) return
        setProfileError(errorText(exc))
        setProfileState('error')
      }
    },
    [mounted]
  )

  const reloadCharacters = useCallback(async (): Promise<void> => {
    if (!token) return
    const req = ++listReqRef.current
    setCharactersState('loading')
    setCharactersError('')
    try {
      const result = await window.exboswitch.getStalzoneCharacters()
      if (!mounted.current || req !== listReqRef.current) return
      setCharacters(result.characters)
      setCharactersState('done')
      if (result.characters.length && !autoLoadedRef.current) {
        autoLoadedRef.current = true
        const first = result.characters[0]
        setQuery(first.name)
        void loadProfile(characterTarget(first))
      }
    } catch (exc) {
      if (!mounted.current || req !== listReqRef.current) return
      setCharactersState('error')
      setCharactersError(errorText(exc))
    }
  }, [token, loadProfile, mounted])

  useEffect(() => {
    if (!token) return
    void reloadCharacters()
    return () => {
      listReqRef.current += 1
      profileReqRef.current += 1
    }
  }, [token, reloadCharacters])

  const submitSearch = (event: React.FormEvent): void => {
    event.preventDefault()
    const value = query.trim()
    if (!value || profileState === 'loading') return
    void loadProfile(value)
  }

  const selectCharacter = (character: CharacterSummary): void => {
    setQuery(character.name)
    void loadProfile(characterTarget(character))
  }

  const refresh = (): void => {
    if (profileState === 'loading') return
    if (lookupQuery.trim()) {
      void loadProfile(lookupQuery)
      return
    }
    if (characters.length) {
      const first = characters[0]
      setQuery(first.name)
      void loadProfile(characterTarget(first))
      return
    }
    void reloadCharacters()
  }

  const filter = statFilter.trim().toLowerCase()
  const statGroups = useMemo(() => {
    const stats = profile?.stats ?? []
    const filtered = filter
      ? stats.filter(
          (stat) =>
            stat.name.toLowerCase().includes(filter) ||
            stat.value.toLowerCase().includes(filter) ||
            stat.id.toLowerCase().includes(filter)
        )
      : stats
    return STAT_CATEGORIES.map((category) => ({
      category,
      items: filtered.filter((stat) => stat.category === category.key)
    })).filter((group) => group.items.length > 0)
  }, [profile, filter])

  const busy = profileState === 'loading' || (charactersState === 'loading' && !profile)

  const footer = token ? (
    <div className="profile-foot">
      <div className="profile-foot-info">
        Регион: {region.toUpperCase()} · eapi.stalzone.net
      </div>
      <div className="profile-foot-actions">
        <button type="button" className="btn btn-ghost btn-compact" onClick={onOpenSettings}>
          Настройки API
        </button>
        <button type="button" className="btn btn-panel btn-compact" disabled={busy} onClick={refresh}>
          {busy ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <Icon name="refresh" size={12} />
          )}
          Обновить
        </button>
        <button type="button" className="btn btn-accent btn-compact" onClick={onClose}>
          Закрыть
        </button>
      </div>
    </div>
  ) : (
    <div className="profile-foot">
      <div className="profile-foot-info">Профиль персонажа STALZONE</div>
      <div className="profile-foot-actions">
        <button type="button" className="btn btn-panel btn-compact" onClick={onClose}>
          Закрыть
        </button>
      </div>
    </div>
  )

  if (!token) {
    return (
      <Modal
        title="Профиль персонажа"
        subtitle="Клан, достижения и статистика через официальный STALZONE API"
        onClose={onClose}
        width={680}
        className="modal-profile"
        footer={footer}
      >
        <div className="profile-setup">
          <div className="profile-setup-icon" aria-hidden="true">
            <Icon name="user" size={22} />
          </div>
          <div className="profile-setup-title">Нужен токен API STALZONE</div>
          <p className="profile-setup-text">
            Профиль персонажа, клан и статистика загружаются с официального API
            eapi.stalzone.net. Укажите токен в настройках — он уже используется для статуса
            выброса.
          </p>
          <p className="profile-setup-note">
            Профиль и информация о клане требуют токен приложения (AppAuth), а список ваших
            персонажей — пользовательский токен (UserAuth). Если у токена нет нужных прав, API
            сообщит об этом.
          </p>
          <button type="button" className="btn btn-accent" onClick={onOpenSettings}>
            Открыть настройки
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title="Профиль персонажа"
      subtitle="Клан, достижения и статистика через официальный STALZONE API"
      onClose={onClose}
      width={920}
      className="modal-profile"
      footer={footer}
    >
      <form className="profile-search" onSubmit={submitSearch}>
        <div className="profile-search-field">
          <span className="profile-search-icon" aria-hidden="true">
            <Icon name="search" size={14} />
          </span>
          <input
            className="input profile-search-input"
            value={query}
            placeholder="Имя персонажа или UUID"
            spellCheck={false}
            autoComplete="off"
            aria-label="Имя персонажа или UUID"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <button
          type="submit"
          className="btn btn-accent"
          disabled={!query.trim() || profileState === 'loading'}
        >
          Найти
        </button>
      </form>

      <div className="profile-chars">
        {charactersState === 'loading' ? (
          <div className="profile-chars-note">
            <span className="spinner" aria-hidden="true" />
            Загружаю список ваших персонажей…
          </div>
        ) : null}

        {charactersState === 'done' && characters.length > 0 ? (
          <div className="profile-chars-row">
            <span className="profile-chars-label">Мои персонажи</span>
            <div className="profile-chars-list">
              {characters.map((character) => {
                const target = characterTarget(character)
                const active = Boolean(
                  (profile?.uuid &&
                    character.uuid &&
                    profile.uuid.toLowerCase() === character.uuid.toLowerCase()) ||
                    (lookupQuery &&
                      target.toLowerCase() === lookupQuery.toLowerCase())
                )
                return (
                  <button
                    key={target || character.name}
                    type="button"
                    className={`profile-char-chip${active ? ' active' : ''}`}
                    title={character.uuid ? `UUID: ${character.uuid}` : character.name}
                    onClick={() => selectCharacter(character)}
                  >
                    <span className="profile-char-name">{character.name}</span>
                    {character.clanTag ? (
                      <span className="profile-char-tag">[{character.clanTag}]</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {charactersState === 'done' && characters.length === 0 ? (
          <div className="profile-chars-note">
            Список персонажей пуст — введите имя или UUID вручную.
          </div>
        ) : null}

        {charactersState === 'error' ? (
          <div className="profile-chars-error">
            <div className="profile-chars-error-text">{charactersError}</div>
            <button
              type="button"
              className="btn btn-panel btn-compact"
              onClick={() => void reloadCharacters()}
            >
              Повторить
            </button>
          </div>
        ) : null}
      </div>

      {profileState === 'loading' ? (
        <div className="profile-loading">
          <span className="spinner" aria-hidden="true" />
          <span>Загружаю профиль…</span>
        </div>
      ) : null}

      {profileState === 'error' ? (
        <div className="profile-error">
          <div className="profile-error-icon" aria-hidden="true">
            <Icon name="info" size={16} />
          </div>
          <div className="profile-error-body">
            <div className="profile-error-title">Не удалось загрузить профиль</div>
            <div className="profile-error-text">{profileError}</div>
            <div className="profile-error-actions">
              <button
                type="button"
                className="btn btn-panel btn-compact"
                onClick={() => void loadProfile(lookupQuery)}
              >
                Повторить
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                onClick={onOpenSettings}
              >
                Настройки API
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {profileState === 'idle' && !profile ? (
        <div className="profile-hint-card">
          <div className="profile-hint-icon" aria-hidden="true">
            <Icon name="search" size={18} />
          </div>
          <div>
            <div className="profile-hint-title">Найдите персонажа</div>
            <p className="profile-hint-text">
              Введите имя персонажа или UUID в поле выше и нажмите «Найти». Если ваш токен
              поддерживает список персонажей, они появятся в строке «Мои персонажи».
            </p>
          </div>
        </div>
      ) : null}

      {profile && profileState === 'done' ? (
        <div className="profile-content">
          <ProfileHero profile={profile} />

          {profile.warnings.length ? (
            <div className="profile-warning" role="status">
              {profile.warnings.map((warning, index) => (
                <div className="profile-warning-line" key={index}>
                  <Icon name="info" size={13} />
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          ) : null}

          {profile.clan ? (
            <ClanSection clan={profile.clan} />
          ) : (
            <div className="profile-card profile-no-clan">
              <Icon name="users" size={15} />
              <span>Персонаж не состоит в клане.</span>
            </div>
          )}

          <section className="profile-card profile-stats">
            <div className="profile-stats-head">
              <div className="profile-stats-title">
                Статистика
                <span className="profile-stats-count">{profile.stats.length}</span>
              </div>
              {profile.stats.length ? (
                <div className="profile-stats-filter">
                  <span className="profile-search-icon" aria-hidden="true">
                    <Icon name="search" size={13} />
                  </span>
                  <input
                    className="input profile-stats-input"
                    value={statFilter}
                    placeholder="Поиск по статистике"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label="Поиск по статистике"
                    onChange={(event) => setStatFilter(event.target.value)}
                  />
                </div>
              ) : null}
            </div>

            {profile.stats.length === 0 ? (
              <div className="profile-stats-empty">
                API не вернул статистику персонажа — возможно, она скрыта настройками приватности.
              </div>
            ) : statGroups.length === 0 ? (
              <div className="profile-stats-empty">
                Ничего не найдено по запросу «{statFilter.trim()}».
              </div>
            ) : (
              statGroups.map((group) => (
                <div className="stats-group" key={group.category.key}>
                  <div className="stats-group-head">
                    <span>{group.category.label}</span>
                    <span className="stats-group-count">{group.items.length}</span>
                  </div>
                  <div className="stats-grid">
                    {group.items.map((stat) => (
                      <div className="stat-row" key={stat.id} title={stat.id}>
                        <span className="stat-name">{stat.name}</span>
                        <span className="stat-value">{stat.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      ) : null}
    </Modal>
  )
}
