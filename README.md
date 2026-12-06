# yuya-claude-mod

Claude Code の Mod。

- 端末に映した惑星の地平線のテーマ
- 入力欄の上に、ほかのセッションの状況と使用量を出す帯
- ほかのセッションが待ちになったら知らせる

このリポジトリがそのまま Mod 本体で、プラグインの置き場（marketplace `local-mods`）も兼ねている。

## このMacに入れる（済み）

手元のフォルダから直接読み込むので、直したら `/reload-plugins` ですぐ反映される。入れ直しは要らない。

```bash
claude plugin marketplace add ~/work/yuya-claude-mod
claude plugin install yuya-claude-mod@local-mods --scope user
```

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

1. `hooks/` などを直す
2. `.claude-plugin/plugin.json` の `version` を上げる
3. 確かめる: `claude plugin validate .` と `claude plugin test .`
4. コミットして `git push`
5. 開いているセッションで `/reload-plugins`（新しく開くセッションには自動で入る）

前の版に戻したいときは `git log` で探して `git checkout <コミット> -- .`。
