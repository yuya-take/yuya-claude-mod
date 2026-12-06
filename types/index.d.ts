// yuya-claude-mod が $.state に置く値の型。

// 実行中 / 許可待ち / 回答待ち / 待機中 / 休止
export type SessionStatus = 'busy' | 'permission' | 'question' | 'idle' | 'stale'

export type SessionRow = {
  id: string
  title: string
  project: string
  status: SessionStatus
  // 最後に動いた時刻（ms）
  updatedAt: number
  isSelf: boolean
  // そのセッション自身が状態を知らせているか（false なら会話記録からの推定）
  isExact: boolean
}

export type UsageBar = {
  label: string
  percent: number
  resetsAt?: string
}

export type UsageView = {
  context?: number
  limits: UsageBar[]
}

declare module 'claude-code' {
  interface PluginState {
    'yuya-claude-mod': {
      sessions: Shaped<SessionRow[]>
      usage: Shaped<UsageView>
    }
  }
}
