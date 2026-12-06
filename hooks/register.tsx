import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit, SessionState, ThemeSetArgs, Timer } from 'claude-code'

import type { SessionRow, SessionStatus, UsageBar, UsageView } from '../types'
import { makeColors } from './make-colors.js'
import { SCENE } from './scene'
import { makeMemo, publishedKey, scanSessions } from './sessions'

// ---- 見た目: 端末に映した惑星の地平線 ----

// 真っ黒ではない、少し明るめの緑灰色の面。アクセントは彩度を落としたセージミント。注意は淡い琥珀、危険は淡い珊瑚色。
const { theme, problems } = makeColors({
  label: 'Horizon Terminal',
  only: 'dark',
  // 危険の塗りは 400 の濃さに。既定の濃さだと、押しかけたときの白文字が読みにくい。
  roles: { accent: '#9ccdbb', danger: { seed: '#eeac9c', fillShade: 400 }, success: '#acd6a4', warning: '#e8c896', pro: '#b8a8f0' },
  dark: {
    gray: {
      anchors: {
        // surface-1 は 0 と 2 のあいだを makeColors に任せる（縁取りの濃さがそろう）。
        'surface-0': '#0e1412',
        'surface-2': '#151e1a',
        'surface-3': '#19221e',
        'text-primary': '#e4e9e4',
        'text-secondary': '#b6c1ba',
        'text-muted': '#8b9890',
      },
    },
  },
})

const SCENE_NAME = 'horizon-terminal'

// すりガラスは深めのぼかしで、計器の線がやわらかく透けるように。
const BACKDROP = { scene: SCENE_NAME, glass: { blur: 20, tint: '#0e1412', opacity: 0.6 } } as const

// 本文はやわらかいゴシック、見出しとツールの行だけ等幅にして端末らしさを残す。
// 吹き出しは角を大きく丸め、淡い緑の縁と、ふんわりした影。
const STYLE: ThemeSetArgs['style'] = {
  Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 25 },
  Heading: { fontFamily: ['mono'], fontWeight: 'medium', color: '#d6ebe1' },
  UserMessage: {
    backgroundColor: '#16201cf2',
    borderColor: '#9ccdbb33',
    borderWidth: 1,
    radius: 16,
    paddingX: 16,
    paddingY: 10,
    shadow: { x: 0, y: 4, blur: 16, color: '#00000040' },
  },
  ToolUse: { fontFamily: ['code'], radius: 12 },
}

// 音（タイトルバーのスピーカーを押したときだけ鳴る）: 低いうなりと、丸い音色の短い合図。
const SOUND: ThemeSetArgs['sound'] = {
  ambience: {
    layers: [{ wave: 'sine', notes: ['A1', 'E2'], drone: true, gain: 0.05, tremolo: { hz: 0.06, depth: 0.3 } }],
    reverb: 0.5,
  },
  cues: {
    send: { layers: [{ wave: 'sine', notes: ['E6'], release: 0.12, gain: 0.08 }], reverb: 0.3 },
    done: { layers: [{ wave: 'triangle', notes: ['C6', 'G6'], step: 0.11, release: 0.16, gain: 0.07 }], reverb: 0.35 },
  },
}

const LOOKS: readonly ThemeSetArgs[] = [
  { colors: theme, backdrop: BACKDROP, overrideColorScheme: 'dark', style: STYLE, sound: SOUND },
  // 音か文字の形を受け付けないビルドでは、一つずつ外して設定し直す。
  { colors: theme, backdrop: BACKDROP, overrideColorScheme: 'dark', style: STYLE },
  { colors: theme, backdrop: BACKDROP, overrideColorScheme: 'dark' },
]

// ---- 入力欄の上の帯: ほかのセッションの状況と使用量 ----

// 形が変わったらタグを変える。前の版が残した値は読まれなくなる。
const sessions = atom({ plugin: 'yuya-claude-mod', key: 'sessions' } as const, [] as SessionRow[], { shape: 'sessions-1' })
const usage = atom({ plugin: 'yuya-claude-mod', key: 'usage' } as const, { limits: [] } as UsageView, { shape: 'usage-1' })

// 端末のタグ。小文字にして、記号も丸いものに。◉ › ✓ は絵文字にならない字を選ぶ。
export const STATUS: Record<SessionStatus, { glyph: string; tag: string; label: string; color: string; rank: number }> = {
  permission: { glyph: '◉', tag: 'wait', label: '許可待ち', color: '#eeac9c', rank: 0 },
  question: { glyph: '?', tag: 'ask', label: '回答待ち', color: '#e8c896', rank: 1 },
  busy: { glyph: '›', tag: 'run', label: '実行中', color: '#9ccdbb', rank: 2 },
  idle: { glyph: '✓', tag: 'done', label: '完了', color: '#aab7b0', rank: 3 },
  stale: { glyph: '·', tag: 'idle', label: '休止', color: '#66766f', rank: 4 },
}

const MUTED = '#8b9890'
const TEXT = '#e4e9e4'
// バーの残りの部分。細い線で、うっすら見える濃さ。
const TRACK = '#4a5852'

const LIMIT_LABELS: Record<string, string> = {
  five_hour: '5h',
  seven_day: 'wk',
  spend_limit: 'spend',
}

// 使用量を帯の形に。％が来ていなくても、トークン数と窓の大きさから出す。
export function toUsage(context: SessionContextUsage, limits: readonly SessionRateLimit[]): UsageView {
  const percent =
    context.percent ?? (context.tokens !== undefined && context.window > 0 ? Math.round((context.tokens / context.window) * 100) : undefined)
  const bars: UsageBar[] = limits.map(limit => ({
    label: LIMIT_LABELS[limit.kind] ?? limit.kind.toLowerCase().slice(0, 6),
    percent: limit.percentUsed,
    ...(limit.resetsAt !== undefined ? { resetsAt: limit.resetsAt } : {}),
  }))
  return { ...(percent !== undefined ? { context: percent } : {}), limits: bars }
}

// ひと目でわかる判定: いちばん余裕のない数字で決める。
export function stamp(view: UsageView): { label: string; color: string } | undefined {
  const values = [...(view.context !== undefined ? [view.context] : []), ...view.limits.map(bar => bar.percent)]
  if (values.length === 0) {
    return undefined
  }
  const worst = Math.max(...values)
  if (worst >= 90) {
    return { label: 'critical', color: '#eeac9c' }
  }
  if (worst >= 75) {
    return { label: 'caution', color: '#e8c896' }
  }
  return { label: 'nominal', color: '#9ccdbb' }
}

// リセットまでの残り時間。時差に左右されないよう、時刻ではなく残りで書く。
export function untilReset(resetsAt: string, now: number): string | undefined {
  const at = Date.parse(resetsAt)
  if (!Number.isFinite(at)) {
    return undefined
  }
  const minutes = Math.max(0, Math.round((at - now) / 60_000))
  if (minutes < 60) {
    return `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours}h${String(minutes % 60).padStart(2, '0')}m`
  }
  return `${Math.floor(hours / 24)}d${hours % 24}h`
}

// 帯に収まるかを測るための幅。全角は 2 マス。
const cols = (text: string) => [...text].reduce((sum, ch) => sum + ((ch.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1), 0)

const clip = (text: string, max: number) => {
  let out = ''
  for (const ch of text) {
    if (cols(out + ch) > max - 1) {
      return `${out}…`
    }
    out += ch
  }
  return out
}

// 文字のバー: 使った分は太い線、残りは細い線。つながって一本のつまみのように見える。
export const textBar = (percent: number, cells: number): [filled: string, rest: string] => {
  const filled = Math.round((Math.min(100, Math.max(0, percent)) / 100) * cells)
  return ['━'.repeat(filled), '─'.repeat(cells - filled)]
}

const barColor = (percent: number) => (percent >= 90 ? '#eeac9c' : percent >= 70 ? '#e8c896' : '#9ccdbb')

// 気にすべきもの（許可待ち、回答待ち）を上に、あとは新しい順。
export const ordered = (rows: readonly SessionRow[]) =>
  [...rows].sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank || b.updatedAt - a.updatedAt)

// ---- 待ちの通知 ----

const WAITING: ReadonlySet<SessionStatus> = new Set<SessionStatus>(['permission', 'question'])

// 前の読み取りでは待っていなかったのに、いま待ちになったほかのセッション。
// 前に見ていないセッションは数えない（読み込み直した直後に、昔の待ちを鳴らさないため）。
export function newlyWaiting(before: ReadonlyMap<string, SessionStatus>, rows: readonly SessionRow[]): SessionRow[] {
  return rows.filter(row => {
    const was = before.get(row.id)
    return !row.isSelf && WAITING.has(row.status) && was !== undefined && was !== row.status
  })
}

const WAIT_TEXT: Partial<Record<SessionStatus, string>> = {
  permission: '許可を待っています',
  question: '回答を待っています',
}

// 音を鳴らした時刻。このModを入れたセッションが並んでいても、最初に気づいた一つだけが鳴らす。
const PING_KEY = 'ping'
const PING_GAP = 10_000
const PING_ASSET = 'sounds/wait.wav'

async function announce($: EngineInterface, rows: readonly SessionRow[]): Promise<void> {
  if (rows.length === 0) {
    return
  }
  for (const row of rows) {
    const status = STATUS[row.status]
    $.ui.toast(`${status.glyph} ${status.tag}  ${clip(row.title, 32)} — ${WAIT_TEXT[row.status] ?? status.label}`, { timeoutMs: 8000 })
  }
  try {
    const now = await $.clock.now()
    const last = await $.store.get(PING_KEY, { isVersioned: true })
    if (typeof last.value === 'number' && now - last.value < PING_GAP) {
      return
    }
    const claim = await $.store.set(PING_KEY, now, { ifVersion: last.version })
    if (claim.isSet) {
      await $.audio.play({ asset: PING_ASSET }, { gain: 0.6 })
    }
  } catch (error) {
    $.ui.log(`yuya-claude-mod: ${String(error)}`)
  }
}

// 読み込み直しのたびに最初から。
const live = {
  memo: makeMemo(),
  selfId: undefined as string | undefined,
  // セッションは待機中で始まり、読み込み直しでも待機中から。変われば session.state が来る。
  self: { status: 'idle' } as SessionState,
  isScanning: false,
  timer: undefined as Timer | undefined,
  // 前の読み取りで見た、セッションごとの状態。
  seen: new Map<string, SessionStatus>(),
}

async function refresh($: EngineInterface): Promise<void> {
  if (live.isScanning) {
    return
  }
  live.isScanning = true
  try {
    const rows = await scanSessions($, live.memo, await $.clock.now(), live.selfId, live.self)
    await update($, sessions, () => rows)
    const fresh = newlyWaiting(live.seen, rows)
    live.seen = new Map(rows.map(row => [row.id, row.status]))
    void announce($, fresh)
    const measured = await $.session.usage().catch(() => undefined)
    if (measured !== undefined) {
      await update($, usage, () => toUsage(measured.context, measured.rateLimits))
    }
  } catch (error) {
    $.ui.log(`yuya-claude-mod: ${String(error)}`)
  } finally {
    live.isScanning = false
  }
}

// このModを入れたセッション同士は、自分の状態をストアで知らせ合う。
async function publish($: EngineInterface): Promise<void> {
  if (live.selfId === undefined) {
    return
  }
  const self = live.self
  const told = { status: self.status, at: await $.clock.now(), ...(self.waitingFor !== undefined ? { waitingFor: self.waitingFor } : {}) }
  await $.store.set(publishedKey(live.selfId), told).catch(() => undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))
    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }
    for (const look of LOOKS) {
      try {
        const set = await $.theme.set(look)
        if (!set.isDrawn) {
          $.ui.status(set.reason)
        }
        break
      } catch (error) {
        $.ui.log(String(error))
      }
    }

    live.selfId = await $.session.id()

    const measured = await $.session.usage().catch(() => undefined)
    if (measured !== undefined) {
      await update($, usage, () => toUsage(measured.context, measured.rateLimits))
    }

    live.timer?.cancel()
    live.timer = $.clock.every(3000, () => void refresh($))
    void publish($)
    void refresh($)

    return next(e)
  })

  on('session.state', async ($, e, next) => {
    live.self = { status: e.status, ...(e.waitingFor !== undefined ? { waitingFor: e.waitingFor } : {}) }
    await publish($)
    void refresh($)

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, usage, () => toUsage(e.context, e.rateLimits))

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    live.timer?.cancel()
    if (live.selfId !== undefined) {
      await $.store.delete(publishedKey(live.selfId)).catch(() => undefined)
    }

    return next(e)
  })

  // 入力欄の上に固定で出す 2 行。sess: ほかのセッション、sys: 使用量。
  // ターミナルでは使用量を StatusLine が出しているので sess の行だけ、それもほかに動いているセッションがあるときだけ。
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    const now = await $.clock.now()
    const use = await read($, usage)
    // 自分のことは見ればわかるので、ほかの動いているセッションだけ。気にすべきものから。
    const others = ordered((await read($, sessions)).filter(row => !row.isSelf && row.status !== 'stale'))
    const isTerminal = e.surface === 'terminal'
    if (isTerminal && others.length === 0) {
      return next(e)
    }

    const room = e.props.bodyColumns - 10
    const chips: { row: SessionRow; title: string }[] = []
    let used = 0
    for (const row of others) {
      const title = clip(row.title, 18)
      const width = 2 + STATUS[row.status].tag.length + 1 + cols(title) + 3
      if (chips.length > 0 && used + width > room) {
        break
      }
      chips.push({ row, title })
      used += width
    }
    const rest = others.length - chips.length

    const bars: UsageBar[] = [...(use.context !== undefined ? [{ label: 'ctx', percent: use.context }] : []), ...use.limits]
    const verdict = stamp(use)
    // 幅に合わせてバーのマス数を変える。
    const cells = e.props.bodyColumns >= 120 ? 10 : e.props.bodyColumns >= 90 ? 8 : 5

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={2} overflow="hidden" alignItems="center">
          <Text size="caption" mono color={MUTED}>
            sess
          </Text>
          {chips.length === 0 && (
            <Text size="caption" mono color={MUTED}>
              — ほかに動いているセッションはありません
            </Text>
          )}
          {chips.map(({ row, title }) => {
            const status = STATUS[row.status]
            return (
              <Box key={row.id} flexDirection="row" gap={1}>
                <Text size="caption" mono weight="medium" color={status.color}>
                  {status.glyph} {status.tag}
                </Text>
                <Text size="caption" mono color={TEXT} wrap="truncate-end">
                  {title}
                </Text>
              </Box>
            )
          })}
          {rest > 0 && (
            <Text size="caption" mono color={MUTED}>
              +{rest}
            </Text>
          )}
        </Box>
        {!isTerminal && (
          <Box flexDirection="row" gap={2} overflow="hidden" alignItems="center">
            <Text size="caption" mono color={MUTED}>
              sys{' '}
            </Text>
            {verdict !== undefined && (
              <Box key="stamp" flexDirection="row" paddingX={1} backgroundColor={`${verdict.color}1a`}>
                <Text size="caption" mono weight="medium" color={verdict.color}>
                  {verdict.label}
                </Text>
              </Box>
            )}
            {bars.length === 0 && (
              <Text size="caption" mono color={MUTED}>
                — 使用量は次の応答のあとに出ます
              </Text>
            )}
            {bars.map(bar => {
              const reset = bar.resetsAt !== undefined ? untilReset(bar.resetsAt, now) : undefined
              const color = barColor(bar.percent)
              const [filled, rest] = textBar(bar.percent, cells)
              return (
                <Box key={bar.label} flexDirection="row" gap={1} alignItems="center">
                  <Text size="caption" mono color={MUTED}>
                    {bar.label}
                  </Text>
                  <Box flexDirection="row">
                    {filled !== '' && (
                      <Text size="caption" mono color={color}>
                        {filled}
                      </Text>
                    )}
                    {rest !== '' && (
                      <Text size="caption" mono color={TRACK}>
                        {rest}
                      </Text>
                    )}
                  </Box>
                  <Text size="caption" mono weight="medium" color={color} tabular>
                    {Math.round(bar.percent)}%
                  </Text>
                  {reset !== undefined && (
                    <Text size="caption" mono color={MUTED}>
                      ↻{reset}
                    </Text>
                  )}
                </Box>
              )
            })}
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE_NAME) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)

    return (
      <Svg
        source={SCENE}
        alt="やわらかいセージ色の細い線で描いた端末の画面。丸い点の星と点線の軌道、線画の惑星の弧に点線の照準が重なり、地平線に桃色の光がにじみ、角の丸い枠の隅にログの行とメーターがあり、淡い光の帯がゆっくり降りる"
        isInteractive
      />
    )
  })
}
