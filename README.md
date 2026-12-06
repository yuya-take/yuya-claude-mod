# mods

Claude Code の Mod を置くところ。このフォルダ自体がプラグインの置き場（marketplace `local-mods`）になっている。

| Mod | 中身 |
| --- | --- |
| [horizon](horizon) | 端末に映した惑星の地平線のテーマ。入力欄の上に、ほかのセッションの状況と使用量を出す帯。ほかのセッションが待ちになったら知らせる |

## このMacに入れる（済み）

```bash
claude plugin marketplace add ~/work/mods
claude plugin install horizon@local-mods --scope user
```

置き場のフォルダから直接読み込むので、入れ直しは要らない。

## 更新する

1. `horizon/` の中を直す
2. `horizon/.claude-plugin/plugin.json` の `version` を上げる
3. 確かめる: `claude plugin validate horizon` と `claude plugin test horizon`
4. コミットする
5. 開いているセッションで `/reload-plugins`（新しく開くセッションには自動で入る）

前の版に戻したいときは `git log` で探して `git checkout <コミット> -- horizon`。
