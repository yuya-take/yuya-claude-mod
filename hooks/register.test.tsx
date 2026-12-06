import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { SessionRow } from '../types'
import { newlyWaiting, stamp, textBar, toUsage, untilReset } from './register'
import { guessStatus, readTail } from './sessions'

const NOW = 1_800_000_000_000
const MIN = 60_000
const jsonl = (...rows: object[]) => rows.map(row => JSON.stringify(row)).join('\n')

const prompt = (cwd: string, text: string) => ({ type: 'user', cwd, message: { role: 'user', content: text } })
const reply = (cwd: string, stop: string, content: object[]) => ({
  type: 'assistant',
  cwd,
  message: { role: 'assistant', stop_reason: stop, content },
})

type Files = Record<string, { text: string; mtimeMs: number }>

const ROOT = '/home/u/.claude/projects'

// ~/.claude/projects の下を、渡した記録だけがあるように見せる。
function fakeProjects(on: On, files: Files): void {
  on('fs.list', (_, e) => {
    if (e.path === ROOT) {
      const dirs = [...new Set(Object.keys(files).map(path => path.slice(ROOT.length + 1).split('/')[0] ?? ''))]
      return {
        value: [
          ...dirs.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: NOW - 1000, isLink: false })),
          { name: '-home-u-old', kind: 'dir' as const, size: 0, mtimeMs: NOW - 30 * 24 * 60 * MIN, isLink: false },
        ],
      }
    }
    const inside = Object.entries(files)
      .filter(([path]) => path.startsWith(`${e.path}/`))
      .map(([path, file]) => ({ name: path.slice(e.path.length + 1), kind: 'file' as const, size: file.text.length, mtimeMs: file.mtimeMs, isLink: false }))
    return { value: inside }
  })
  on('fs.read', (_, e) => ({ value: files[e.path]?.text.slice(e.offset ?? 0) ?? '' }))
}

function fakeSession(on: On): void {
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
  on('session.id', () => ({ value: 'self' }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 60 * MIN,
      context: { window: 200_000, tokens: 96_000, percent: 48 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 21, resetsAt: new Date(NOW + 134 * MIN).toISOString() }],
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

test('会話記録の末尾から、題名・作業フォルダ・最後の発言を読む', () => {
  const info = readTail(
    jsonl(
      prompt('/home/u/work', 'make a mod'),
      reply('/home/u/work', 'end_turn', [{ type: 'text', text: 'done' }]),
      { type: 'custom-title', customTitle: 'Mod making' },
      { type: 'last-prompt', lastPrompt: 'make a mod' },
    ),
    false,
  )

  expect(info.title).toBe('Mod making')
  expect(info.cwd).toBe('/home/u/work')
  expect(info.last).toEqual({ role: 'assistant', stop: 'end_turn', asks: false })
})

test('質問で止まっていれば回答待ち、ツールの途中なら実行中、終われば待機中、古ければ休止', () => {
  const asking = readTail(
    jsonl(
      prompt('/w', 'go'),
      reply('/w', 'tool_use', [{ type: 'thinking', thinking: '...' }]),
      reply('/w', 'tool_use', [{ type: 'tool_use', name: 'AskUserQuestion', input: {} }]),
    ),
    false,
  )
  const running = readTail(jsonl(prompt('/w', 'go'), reply('/w', 'tool_use', [{ type: 'tool_use', name: 'Bash', input: {} }])), false)
  const finished = readTail(jsonl(prompt('/w', 'go'), reply('/w', 'end_turn', [{ type: 'text', text: 'ok' }])), false)

  expect(guessStatus(asking, 5000)).toBe('question')
  expect(guessStatus(running, 5000)).toBe('busy')
  expect(guessStatus(finished, 5000)).toBe('idle')
  expect(guessStatus(finished, 2 * 60 * MIN)).toBe('stale')
})

test('前のやりとりの質問は、今の状態に数えない', () => {
  const info = readTail(
    jsonl(
      reply('/w', 'tool_use', [{ type: 'tool_use', name: 'AskUserQuestion', input: {} }]),
      { type: 'user', cwd: '/w', message: { role: 'user', content: [{ type: 'tool_result', content: 'A' }] } },
      reply('/w', 'tool_use', [{ type: 'thinking', thinking: '...' }]),
    ),
    false,
  )

  expect(info.last?.asks).toBe(false)
})

test('入力欄の上の帯に、ほかのセッションの状態と、デスクトップでは使用量のバーも出す', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home/u' })
  // 別のセッションは、自分で「許可待ち」を知らせている。
  mock.store(on, { 'state:other': { status: 'waiting', waitingFor: 'permission prompt', at: NOW - 1000 } })
  fakeProjects(on, {
    [`${ROOT}/-home-u-work/self.jsonl`]: {
      text: jsonl(prompt('/home/u/work', 'hi'), reply('/home/u/work', 'end_turn', []), { type: 'custom-title', customTitle: 'Mod making' }),
      mtimeMs: NOW - 30_000,
    },
    [`${ROOT}/-home-u-work/other.jsonl`]: {
      text: jsonl(prompt('/home/u/api', 'deploy'), reply('/home/u/api', 'tool_use', [{ type: 'tool_use', name: 'Bash', input: {} }])),
      mtimeMs: NOW - 2000,
    },
    [`${ROOT}/-home-u-blog/blog.jsonl`]: {
      text: jsonl(prompt('/home/u/blog', 'write the post'), reply('/home/u/blog', 'end_turn', [])),
      mtimeMs: NOW - 2 * 60 * MIN,
    },
  })
  fakeSession(on)

  await $.session.start({ cwd: '/home/u/work', surface: 'desktop', isInteractive: true })
  await clock.settle()

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({
      plugin: 'yuya-claude-mod',
      component: 'AbovePrompt',
      requestId: 'band',
      surface,
      props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 9 }, view: {} },
    })

    // このセッション自身と、2 時間動いていない blog は出さない。許可待ちの api だけ。
    const tags = (await ui.findAll({ type: 'Text', text: /(wait|ask|run|done|idle)$/ })).map(found => found.text)
    expect(tags).toEqual(['◉ wait'])
    // 題名のない記録は、作業フォルダの名前で出す。
    expect(await ui.find({ type: 'Text', text: /^api$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Mod making/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^sess$/ })).toBeDefined()

    if (surface === 'terminal') {
      // ターミナルでは、使用量は StatusLine に任せて出さない。
      expect(await ui.find({ type: 'Text', text: /^sys/ })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /^ctx$/ })).toBeUndefined()
    } else {
      // 使用量: いちばん高い 48% でも 75% 未満なので nominal。バーは幅 100 で 8 マス、使った分は太い線、残りは細い線。
      expect(await ui.find({ type: 'Text', text: /^nominal$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^ctx$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^━━━━$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^────$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^48%$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^5h$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^━━$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^──────$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^21%$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^↻2h14m$/ })).toBeDefined()
    }

    // 絵は使わず、どの画面でも文字だけ。
    expect((await ui.findAll({ type: 'Svg' })).length).toBe(0)
    await ui.unmount()
  }
})

test('ターミナルでは、ほかに動いているセッションがなければ帯を出さない', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home/u' })
  mock.store(on)
  fakeProjects(on, {
    [`${ROOT}/-home-u-work/self.jsonl`]: {
      text: jsonl(prompt('/home/u/work', 'hi'), reply('/home/u/work', 'end_turn', [])),
      mtimeMs: NOW - 30_000,
    },
  })
  fakeSession(on)

  await $.session.start({ cwd: '/home/u/work', surface: 'terminal', isInteractive: true })
  await clock.settle()

  const props = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 9 }, view: {} }
  const terminal = await $.ui.mount({ plugin: 'yuya-claude-mod', component: 'AbovePrompt', requestId: 'band', surface: 'terminal', props })
  expect(await terminal.find({ type: 'Text', text: /^sess$/ })).toBeUndefined()
  expect(await terminal.find({ type: 'Text', text: /^sys/ })).toBeUndefined()
  await terminal.unmount()

  // デスクトップでは、いつもの 2 行を出す。
  const desktop = await $.ui.mount({ plugin: 'yuya-claude-mod', component: 'AbovePrompt', requestId: 'band', surface: 'desktop', props })
  expect(await desktop.find({ type: 'Text', text: /ほかに動いているセッションはありません/ })).toBeDefined()
  expect(await desktop.find({ type: 'Text', text: /^nominal$/ })).toBeDefined()
  await desktop.unmount()
})

test('ほかのセッションが回答待ちになったら、トーストと音で一度だけ知らせる', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home/u' })
  mock.store(on)
  const files: Files = {
    [`${ROOT}/-home-u-work/self.jsonl`]: {
      text: jsonl(prompt('/home/u/work', 'hi'), reply('/home/u/work', 'end_turn', [])),
      mtimeMs: NOW - 30_000,
    },
    [`${ROOT}/-home-u-docs/worker.jsonl`]: {
      text: jsonl(prompt('/home/u/docs', 'write'), reply('/home/u/docs', 'tool_use', [{ type: 'tool_use', name: 'Bash', input: {} }])),
      mtimeMs: NOW - 2000,
    },
  }
  fakeProjects(on, files)
  fakeSession(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  const plays: unknown[] = []
  on('audio.play', (_, e) => {
    plays.push(e.clip)
    return { value: undefined }
  })

  await $.session.start({ cwd: '/home/u/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  // 最初に見たときは実行中なので、何も知らせない。
  expect(toasts).toEqual([])

  // docs のセッションが質問を出して止まる。
  files[`${ROOT}/-home-u-docs/worker.jsonl`] = {
    text: jsonl(
      prompt('/home/u/docs', 'write'),
      reply('/home/u/docs', 'tool_use', [{ type: 'tool_use', name: 'AskUserQuestion', input: {} }]),
    ),
    mtimeMs: NOW + 1000,
  }
  await clock.advance(3000)
  await clock.settle()

  expect(toasts).toEqual(['? ask  docs — 回答を待っています'])
  expect(plays).toEqual([{ asset: 'sounds/wait.wav' }])

  // 待ちが続いているあいだは、もう鳴らさない。
  await clock.advance(3000)
  await clock.settle()
  expect(toasts.length).toBe(1)
  expect(plays.length).toBe(1)
})

test('待ちに変わったほかのセッションだけを拾う', () => {
  const row = (id: string, status: SessionRow['status'], isSelf = false): SessionRow => ({
    id,
    title: id,
    project: id,
    status,
    updatedAt: NOW,
    isSelf,
    isExact: false,
  })
  const before = new Map<string, SessionRow['status']>([
    ['a', 'busy'],
    ['b', 'question'],
    ['me', 'busy'],
    ['c', 'question'],
  ])
  const now = [row('a', 'permission'), row('b', 'question'), row('me', 'permission', true), row('c', 'permission'), row('new', 'question')]

  // a は実行中から許可待ちに、c は回答待ちから許可待ちに。b は変わらず、自分と初めて見るものは数えない。
  expect(newlyWaiting(before, now).map(found => found.id)).toEqual(['a', 'c'])
})

test('判定のスタンプは、いちばん余裕のない数字で変わる', () => {
  expect(stamp({ limits: [] })).toBeUndefined()
  expect(stamp({ context: 30, limits: [{ label: '5h', percent: 55 }] })?.label).toBe('nominal')
  expect(stamp({ context: 80, limits: [] })?.label).toBe('caution')
  expect(stamp({ context: 10, limits: [{ label: 'wk', percent: 93 }] })?.label).toBe('critical')
})

test('文字のバーとリセットまでの残り時間', () => {
  expect(textBar(0, 8)).toEqual(['', '────────'])
  expect(textBar(48, 8)).toEqual(['━━━━', '────'])
  expect(textBar(100, 5)).toEqual(['━━━━━', ''])
  expect(textBar(130, 4)).toEqual(['━━━━', ''])
  expect(untilReset(new Date(NOW + 45 * MIN).toISOString(), NOW)).toBe('45m')
  expect(untilReset(new Date(NOW + 125 * MIN).toISOString(), NOW)).toBe('2h05m')
  expect(untilReset(new Date(NOW + (3 * 24 + 4) * 60 * MIN).toISOString(), NOW)).toBe('3d4h')
})

test('％が来ていなくても、トークン数からコンテキストの使用量を出す', () => {
  expect(toUsage({ window: 200_000, tokens: 50_000 }, []).context).toBe(25)
  expect(toUsage({ window: 200_000 }, []).context).toBeUndefined()
})
