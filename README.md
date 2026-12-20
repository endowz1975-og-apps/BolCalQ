# BolCalQ（ボルト計算）

締める物の厚みからボルトの長さを出し、SW・PW・NT（座金・ナット）の数量をまとめて集計するブラウザアプリです。電波の届かない現場でも使えます。

- 使う: https://bolcalq.endowz1975.workers.dev/
- 使い方: https://bolcalq.endowz1975.workers.dev/manual.html
- インストール不要。スマホ・PCのブラウザで動き、ホーム画面に追加すればオフラインでも使えます。

<img src="https://oreslab.endowz1975.workers.dev/img/bolcalq.png" alt="BolCalQ の画面" width="300">

## できること

- **ボルトの長さを計算**：締める物の厚みから、規格セット（厚み表）を選んで計算します。
- **オーダー・ユニットごとに入力**して、SW・PW・NT の数量を一覧で集計します。
- **ファイルで受け渡し・取り込み**：何人かで手分けして入力したものを、1つにまとめられます。

## 作り方（開発者向け）

- アプリ本体は `app/` の中。計算の中身は `app/engine.js` です。
- 自動テスト: `node tests/run.js`（計算を直したら必ず流す）。詳しくは [`tests/README.md`](tests/README.md)。
- 開発者モード: アドレスに `?debug=1` を付けて開くと、「設定」タブにテストデータの枠が出ます。
- 公開用フォルダの作成: `node scripts/build.js` → `dist/`（開発者モードのファイルは入れない）
- 公開（Cloudflare）: `node scripts/build.js && npx wrangler deploy`（`dist/` を配信）
- 中身を変えたら、`app/sw.js` の `VERSION` を上げてください（オフライン用の保存が入れ替わります）。

## ライセンス・クレジット

- コード: MIT License（`LICENSE`）
- 猫の画像: 転用・再配布はご遠慮ください。
- プログラムを書くのは、Anthropic 社の Claude 君に丸ごとぶん投げました。
