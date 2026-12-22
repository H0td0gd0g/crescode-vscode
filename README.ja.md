# Crescode for VS Code

[English](README.md)

[Crescode](https://github.com/H0td0gd0g/crescode) の設計図を、コードの横に表示するVS Code拡張です。

- ファイルと関数を、状態と完了率つきで一覧にする
- 関数を押すと、コードの定義に移動する
- 右の鉛筆で状態を変えると、Crescodeに保存される。ブラウザでの変更も数秒で反映される
- 設計図にあってコードにない関数に「コードになし」と表示する。「完了」なのにないものは警告の印になる

## 使う

1. Crescodeを起動する（新しい版が必要）
2. [`crescode-0.2.1.vsix`](https://github.com/CrescodePlugins/crescode-vscode/releases/latest) を入れる: `code --install-extension crescode-0.2.1.vsix`
3. コードのフォルダを開き、左端の月のアイコンを押す
4. プロジェクトを選ぶ（Crescodeでパスワードを使っている場合は、先にログインする）

選んだプロジェクトは、フォルダごとに記憶します。ポートを変えた場合は、設定の `crescode.url` を直します。

## 関数の探し方

設計図のファイル名（`api/auth.py`）と関数名（`login`、`User.save`、`User::save`）を手がかりに、コードの文字を調べます。
対応する言語は、Python、C、C++、JavaScript、TypeScript、Java、C#、Go、Rust、Kotlin、Swift、Ruby、PHP、Lua、Dart、シェルです。
ほかの言語では、名前が最初に出てくる行に移動します。

マクロで作られる関数や、特殊な書き方の関数は見つからないことがあります。

## 通信

このPCのCrescode（`localhost` か `127.0.0.1`）とだけ通信します。コードの内容はどこにも送りません。
パスワードは保存せず、接続用のキーだけをVS Codeの安全な保管場所に入れます。

## 開発

Node.js 22以上が必要です。

```sh
npm install
npm test                  # 単体テスト
test/integration.sh       # 本物のVS CodeとCrescodeで確かめる（Dockerとxvfbが必要）
npm run package           # VSIXを作る
```

## ライセンス

[Apache License 2.0](LICENSE)
