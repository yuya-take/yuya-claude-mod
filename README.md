# yuya-claude-mod

Claude Code の Mod を置くところ。このリポジトリ自体がプラグインの置き場（marketplace `local-mods`）になっている。

| Mod | 中身 |
| --- | --- |
| [yuya-claude-mod](yuya-claude-mod) | 端末に映した惑星の地平線のテーマ。入力欄の上に、ほかのセッションの状況と使用量を出す帯。ほかのセッションが待ちになったら知らせる |

## このMacに入れる（済み）

```bash
claude plugin marketplace add ~/work/mods
claude plugin install yuya-claude-mod@local-mods --scope user
```

置き場のフォルダから直接読み込むので、入れ直しは要らない。

## ほかのMacに入れる

ターミナルの `claude` の入力欄で:

```
/plugin install yuya-claude-mod --marketplace yuya-take/yuya-claude-mod
```

こちらは入れたときの写しで動くので、更新を取り込むときは:

```bash
claude plugin marketplace update local-mods
claude plugin update yuya-claude-mod@local-mods
```

## 更新する

1. `yuya-claude-mod/` の中を直す
2. `yuya-claude-mod/.claude-plugin/plugin.json` の `version` を上げる
3. 確かめる: `claude plugin validate yuya-claude-mod` と `claude plugin test yuya-claude-mod`
4. コミットして `git push`
5. 開いているセッションで `/reload-plugins`（新しく開くセッションには自動で入る）

前の版に戻したいときは `git log` で探して `git checkout <コミット> -- yuya-claude-mod`。
