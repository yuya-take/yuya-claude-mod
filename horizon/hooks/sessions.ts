import type { EngineInterface, SessionState } from 'claude-code'

import type { SessionRow, SessionStatus } from '../types'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

// 一覧に出すのは、12 時間以内に動いたセッションの新しい順 8 件。
const SHOW = 8
const RECENT_FILE = 12 * HOUR
// プロジェクトのフォルダは数百あるので、3 日以内に新しいセッションができたものだけ見る。
const RECENT_DIR = 72 * HOUR
const DIR_RESCAN = 30_000
const TAILS = [131_072, 1_048_576] as const

// 各セッションが自分で知らせる状態（このパネルを入れたセッションだけが書く）。
export type Published = SessionState & { at: number }
export const publishedKey = (id: string) => `state:${id}`

// 会話記録の末尾から読み取ったこと。
export type TailInfo = {
  title?: string
  lastPrompt?: string
  cwd?: string
  // 最後の発言: 誰が、どう終わったか、ユーザーへの質問で止まっているか。
  last?: { role: 'user' | 'assistant'; stop?: string; asks: boolean }
}

const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

type Entry = {
  type?: unknown
  isSidechain?: unknown
  cwd?: unknown
  customTitle?: unknown
  lastPrompt?: unknown
  message?: { stop_reason?: unknown; content?: unknown }
}

const toolNames = (entry: Entry): string[] => {
  const content = entry.message?.content
  if (!Array.isArray(content)) {
    return []
  }
  return content.flatMap(block =>
    typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'tool_use'
      ? [String((block as { name?: unknown }).name ?? '')]
      : [],
  )
}

// JSONL の末尾を後ろから読み、題名・作業フォルダ・最後の発言を拾う。
export function readTail(text: string, isCut: boolean): TailInfo {
  const lines = text.split('\n')
  if (isCut) {
    lines.shift()
  }
  const info: TailInfo = {}
  let pendingTools: string[] = []
  let isPastTurn = false

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (line === undefined || line.length === 0) {
      continue
    }
    let entry: Entry
    try {
      entry = JSON.parse(line) as Entry
    } catch {
      continue
    }
    if (info.title === undefined && entry.type === 'custom-title' && typeof entry.customTitle === 'string') {
      info.title = entry.customTitle
    }
    if (info.lastPrompt === undefined && entry.type === 'last-prompt' && typeof entry.lastPrompt === 'string') {
      info.lastPrompt = entry.lastPrompt
    }
    const isTalk = (entry.type === 'user' || entry.type === 'assistant') && entry.isSidechain !== true
    if (!isTalk) {
      continue
    }
    if (info.cwd === undefined && typeof entry.cwd === 'string') {
      info.cwd = entry.cwd
    }
    if (info.last === undefined) {
      const stop = entry.message?.stop_reason
      info.last = {
        role: entry.type === 'assistant' ? 'assistant' : 'user',
        stop: typeof stop === 'string' ? stop : undefined,
        asks: false,
      }
      pendingTools = toolNames(entry)
    } else if (entry.type === 'user') {
      // ユーザーの行より前は前のやりとりなので、ツール名はもう探さない。
      isPastTurn = true
    } else if (!isPastTurn && info.last.role === 'assistant' && pendingTools.length === 0) {
      // ツール呼び出しは考えの後ろに別の行で並ぶので、直前のアシスタント行も見る。
      pendingTools = toolNames(entry)
    }
    if (info.last.role === 'assistant' && pendingTools.some(name => ASKING_TOOLS.has(name))) {
      info.last.asks = true
    }
    if (info.title !== undefined && info.cwd !== undefined && info.last !== undefined && info.lastPrompt !== undefined) {
      break
    }
  }
  return info
}

// 会話記録だけから状態を推し量る。ツールの実行中と許可待ちは見分けられないので、実行中に寄せる。
export function guessStatus(info: TailInfo, ageMs: number): SessionStatus {
  if (ageMs > HOUR) {
    return 'stale'
  }
  const last = info.last
  if (last === undefined) {
    return 'idle'
  }
  if (last.role === 'assistant') {
    if (last.stop === 'tool_use') {
      return last.asks ? 'question' : 'busy'
    }
    if (last.stop === undefined) {
      return ageMs < 2 * MINUTE ? 'busy' : 'idle'
    }
    return 'idle'
  }
  return ageMs < 10 * MINUTE ? 'busy' : 'idle'
}

// セッション自身が知らせた状態を、一覧の言葉に直す。
export function fromState(state: SessionState): SessionStatus {
  if (state.status === 'busy') {
    return 'busy'
  }
  if (state.status === 'waiting') {
    const askedForLeave =
      state.waitingFor === 'permission prompt' ||
      state.waitingFor === 'sandbox request' ||
      state.waitingFor === 'worker request'
    return askedForLeave ? 'permission' : 'question'
  }
  return 'idle'
}

const baseName = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? path

const shorten = (text: string, max: number) => {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

type File = { id: string; path: string; dirName: string; mtimeMs: number; size: number }
type Parsed = { size: number; mtimeMs: number; info: TailInfo }

// 読み手の覚え書き。読んだ記録は大きさが変わるまで使い回す。
export type Memo = { root?: string; dirs: string[]; dirsAt: number; cache: Map<string, Parsed> }
export const makeMemo = (): Memo => ({ dirs: [], dirsAt: 0, cache: new Map() })

async function listFiles($: EngineInterface, memo: Memo, now: number): Promise<File[]> {
  if (memo.root === undefined) {
    const home = await $.env.get('HOME')
    if (home === undefined) {
      return []
    }
    memo.root = `${home}/.claude/projects`
  }
  const root = memo.root
  if (now - memo.dirsAt > DIR_RESCAN) {
    const entries = await $.fs.list(root).catch(() => [])
    memo.dirs = entries.filter(d => d.kind === 'dir' && now - d.mtimeMs < RECENT_DIR).map(d => d.name)
    memo.dirsAt = now
  }
  const found: File[] = []
  for (const dirName of memo.dirs) {
    const entries = await $.fs.list(`${root}/${dirName}`).catch(() => [])
    for (const f of entries) {
      if (f.kind === 'file' && f.name.endsWith('.jsonl') && now - f.mtimeMs < RECENT_FILE) {
        found.push({ id: f.name.slice(0, -'.jsonl'.length), path: `${root}/${dirName}/${f.name}`, dirName, mtimeMs: f.mtimeMs, size: f.size })
      }
    }
  }
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs)
}

async function parseFile($: EngineInterface, memo: Memo, file: File): Promise<TailInfo> {
  const held = memo.cache.get(file.path)
  if (held !== undefined && held.size === file.size && held.mtimeMs === file.mtimeMs) {
    return held.info
  }
  let info: TailInfo = {}
  for (const length of TAILS) {
    const offset = Math.max(0, file.size - length)
    const text = await $.fs.read(file.path, { offset, length }).catch(() => '')
    info = readTail(typeof text === 'string' ? text : '', offset > 0)
    if (info.last !== undefined && info.cwd !== undefined) {
      break
    }
  }
  memo.cache.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, info })
  return info
}

async function toldState($: EngineInterface, id: string): Promise<Published | undefined> {
  const told = await $.store.get(publishedKey(id)).catch(() => undefined)
  if (typeof told !== 'object' || told === null || typeof (told as Published).at !== 'number') {
    return undefined
  }
  return told as Published
}

// 最近動いたセッションを読み、状態つきの一覧にする。
export async function scanSessions(
  $: EngineInterface,
  memo: Memo,
  now: number,
  selfId: string | undefined,
  self: SessionState | undefined,
): Promise<SessionRow[]> {
  const all = await listFiles($, memo, now)
  const picked = all.slice(0, SHOW)
  const mine = all.find(f => f.id === selfId)
  if (mine !== undefined && !picked.includes(mine)) {
    picked.push(mine)
  }

  const rows: SessionRow[] = []
  for (const file of picked) {
    const info = await parseFile($, memo, file)
    const age = now - file.mtimeMs
    const isSelf = file.id === selfId
    let status = guessStatus(info, age)
    let isExact = false

    if (isSelf && self !== undefined) {
      status = fromState(self)
      isExact = true
    } else {
      const told = await toldState($, file.id)
      if (told !== undefined && told.at >= file.mtimeMs - 2 * MINUTE) {
        status = fromState(told)
        isExact = true
        // 知らせたまま止まったセッションは、しばらくしたら休止とみなす。
        if (status === 'busy' && now - Math.max(told.at, file.mtimeMs) > 15 * MINUTE) {
          status = 'stale'
        }
      }
    }
    if (status === 'idle' && age > HOUR) {
      status = 'stale'
    }

    const project = info.cwd !== undefined ? baseName(info.cwd) : (file.dirName.split('-').filter(Boolean).pop() ?? file.dirName)
    const title = info.title ?? (info.lastPrompt !== undefined ? shorten(info.lastPrompt, 36) : project)
    rows.push({ id: file.id, title, project, status, updatedAt: file.mtimeMs, isSelf, isExact })
  }
  return rows
}
