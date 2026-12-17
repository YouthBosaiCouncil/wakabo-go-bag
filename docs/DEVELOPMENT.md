# 開発とテスト

## 環境

Node.js 24.15以降の24系または26系、npm 11.19.1以上を使用します。Firebase CLI 16のエミュレーターにはJava 25以上が必要です。CIはJava 25です。24系の下限はnpm 12とFirebase CLIの任意依存の対応範囲に合わせています。`engine-strict` が有効です。Node.js 24.15.0と26.0.0に同梱のnpm 11.12.1は要件を満たさないため、各系列の最新パッチを推奨します。`node -v` と `npm -v` で両方のバージョンを確認してください。Node.jsのバージョンを切り替えた場合は `npm ci --ignore-scripts` をやり直してください。

```sh
npm run verify:lock
npm ci --ignore-scripts
npm run dev:local
```

`dev:local` は `demo-wakabo` のAuthとFirestore、教材・セッション、開発サーバーをまとめて起動します。ホストはすべて `127.0.0.1` です。ブラウザーでは [ローカルの公開ワーク](http://127.0.0.1:3000/) を開きます。テストアカウントは [README](../README.md) にあります。ターミナルでCtrl+Cを押すと終了します。

| ポート | 用途 |
| --- | --- |
| 3000 | Next.js |
| 3100 | Playwrightが起動する独立した本番ビルド |
| 8180 | Firestoreエミュレーター |
| 9099 | Authエミュレーター |

`npm run dev` は通常の環境設定を使います。設定が空なら練習モードです。開発と本番ビルドは過去のWindowsでの起動問題を考慮しWebpackを使用します。Turbopackは `npm run dev:turbo` で試せます。実プロジェクトに向けた操作は [運用手順](FIREBASE_GUIDE.md) を確認してください。

## 実装の構成

| 場所 | 責務 |
| --- | --- |
| `src/app/` | App Router、ルートレイアウト、練習・参加・集計の切り替え、管理者の入口、エラー表示 |
| `src/proxy.ts` と `next.config.ts` | リクエストごとのCSP、共通ヘッダー、画像キャッシュ |
| `src/components/` | 共通ヘッダー、テーマ、ダイアログ、入力・通知、イラスト |
| `src/modules/participant/` | 絞り込み、選択、バッグ、確認、再送、練習リスト |
| `src/modules/admin/` | 教材編集、セッション、招待、参加者と共通の集計表示 |
| `src/domain/` | Zod契約、教材、検索、集計差分、CSV |
| `src/lib/` | ブラウザー用Firebase Auth、管理者の状態、Bearer認証付きHTTPクライアント |
| `src/server/` | Firebase Admin SDK、環境検査、API認証・認可、Firestore処理、移行、メンテナンス |
| `compat/` | `fetch-blob` 向けの標準例外と、開発時の `exegesis` 向けJSON Pointer変換。どちらも外部依存なし |
| `scripts/` | ローカル起動、依存・ビルド検証、運用権限と移行 |

教材は作成時点の名前・ID・説明・順序・カテゴリーをセッションに複製します。管理一覧は作成日時と文書IDの降順で最大30件ずつ読み込みます。名前検索と状態フィルターの対象は表示用に取得済みの範囲です。古いデータは「さらに表示」で読み込んでください。コード、教材の品目一覧は必要なときだけ取得します。

### データ

Firestoreの基点は `artifacts/{projectId}/public/data` です。すべてのクライアントからの直接アクセスはルールで拒否します。

| 基点からのパス | 内容 |
| --- | --- |
| `v2Catalogs/{id}` と `versions/{version}` | 最新の教材と変更履歴。更新時に元の版を照合 |
| `v2Sessions/{id}` | 固定教材、受付状態、コードの世代、チーム数 |
| `v2Sessions/{id}/teams` | 授業のチーム番号とコード |
| `v2Sessions/{id}/members` | UIDおよびチームに対応する参加資格と世代 |
| `v2Sessions/{id}/answers` | 提出内容。参加者UIDを保存せず、授業ではチームごとに更新 |
| `v2Sessions/{id}/receipts` | UID・チーム・世代・回答IDで照合する受領記録。内容のハッシュ値と提出日時 |
| `v2Sessions/{id}/aggregates/current` | 回答数または提出チーム数と品目ごとの選択数 |
| `v2Invites` | 16桁コードのSHA-256による索引 |
| `v2Settings/public` | 現在トップに公開しているセッションID |
| `v2RateLimits` と `v2Audit` | 回数制限と管理操作履歴 |

提出は参加資格、受付状態、選択、受領記録を照合します。授業の場合だけ前の回答を読み、同じトランザクションで回答と受領記録を書き、品目ごとの増減と新規件数を `FieldValue.increment` で反映します。集計が存在しない場合は全体が失敗します。再送確認ができた場合は締め切り後でも同じ内容の受領を返します。旧形式の品目配列による受領記録も照合します。コード再発行後は新たな参加資格が必要です。

### 表示とアクセシビリティ

- 画面全体の配色・余白・フォーカス・印刷は `src/app/globals.css`、各画面のスタイルはモジュール内のCSSにあります。端末のモーション軽減設定にも対応します。
- 画像は `public/art` にあるローカルのWebPです。品目の絵は216pxと `small/` の108pxを使い分けます。新しく追加する場合は両サイズを用意し、`src/domain/catalog.ts` とテストを更新します。旧版の線画キーと区別するため、明示したイラストには `art-`、線画には `line-` を付けます。
- 見出しはM PLUS Rounded 1cの900ウェイトをローカル配信します。使用文字をサブセット化しています。収録外の文字や動的な名前にはシステムフォントを使います。[SIL Open Font License](../public/OFL-MPLUS.txt) を同梱しています。
- `<dialog>` のEsc、フォーカス復帰、確認画面、件数の読み上げ、最低幅320pxでの操作、文字の拡大、ダークモード、長い品目名を変更時に確認します。

### 見出しのフォントを更新するとき

同梱したフォントは `@fontsource/m-plus-rounded-1c@5.3.1` の `files/m-plus-rounded-1c-japanese-900-normal.woff2` をFontTools 4.61.1で加工したものです。通常のビルドには加工ツールも外部フォントへの通信も必要ありません。見出しや基本セットの名称を変える場合は、元のファイルを用意し、次のように使用文字を集めて再生成します。例はBash、ripgrep、WOFF2対応のFontToolsを使います。

```sh
source_font=/path/to/m-plus-rounded-1c-japanese-900-normal.woff2
characters=$(mktemp)
{
  node --input-type=module -e 'import { basicItems } from "./src/domain/catalog.ts"; console.log(basicItems.map(i => i.name).join(""), "0123456789! 何を持っていく？");'
  rg --no-filename -g '*.tsx' '<Title|title=|title:|防災もちだしバッグ|マイバッグ' src
} > "$characters"
pyftsubset "$source_font" --text-file="$characters" --flavor=woff2 --output-file=src/app/rounded.woff2
```

複数行に分けた見出しや、別のファイルから組み立てた文言は、抽出した文字に不足がないか確認してください。管理者が任意に付けた品目名には代替フォントも使われます。

## 依存関係を更新するとき

1. 直接依存と推移的依存の更新候補を `npm outdated` と `npm outdated --all` で確認します。後者には未使用の任意依存や、呼び出し元が許容していないメジャーも表示されます。互換性やサポート状況を確認し、依存元の更新を優先してください。
2. `package.json` と `package-lock.json` を一緒に更新します。`overrides` は親パッケージの特定バージョンに限定します。上流が修正済みなら指定を削除し、実際の解決先を `npm ls --all` で確認します。
3. ローカル実装を変更するときは、元のパッケージを読み込む側のAPIを確認し、`tests/adapters.test.ts` も更新します。レビュー後に `index.cjs` の改行をLFに揃えて算出したSHA-256を `scripts/verify-lock.mjs` に反映します。上流で代替が不要になった場合はフォルダー、宣言、検査、関連テストを一緒に整理します。
4. `npm run verify:lock`、`npm ci --ignore-scripts`、以下の検証を実行します。開発用を除いた構成の検証は、作業用の依存を消さないよう別のチェックアウトで `npm ci --omit=dev --ignore-scripts` を実行します。

Firebase CLIはこのプロジェクトのAuthとFirestore、運用者のログインに使用します。Data Connectの内蔵PGliteは対象外です。追加前には[依存管理の注意点](SECURITY.md#依存関係)を確認してください。

## 検証手順

```sh
npm run check
npm audit --omit=dev
npm exec --offline -- playwright install chromium firefox webkit
E2E_ALL_BROWSERS=true npm run test:e2e
```

3ブラウザーの例はPOSIXシェル用です。PowerShellでは先に `$env:E2E_ALL_BROWSERS="true"` を設定します。Linux環境でブラウザーの共有ライブラリが不足する場合は、管理できる環境で `npm exec --offline -- playwright install --with-deps chromium firefox webkit` を使用してください。`--offline` はnpmによるCLIの追加取得を防ぎます。ブラウザー本体の取得にはネットワークが必要です。

| コマンド | 確認すること |
| --- | --- |
| `npm run verify:lock` | 配布URL、SHA-512、安定版と非推奨表示、限定した上書き、ローカル実装のSHA-256、インストール時スクリプト |
| `npm run typecheck` と `npm run lint` | TypeScriptと型情報付きOxlint。警告も失敗 |
| `npm test` | ロックファイル、ローカル実装の互換性、入力、CSV、集計、日本語検索、イラスト、移行、環境・IAM・機密ファイル |
| `npm run test:emulator` | AuthとFirestore、ルール、認可、競合、50チームの同時提出、再発行・削除・移行 |
| `npm run build` | 環境検査、CommonJSの互換性、静的解析、Next.js本番ビルド |
| `npm run test:e2e` | エミュレーターと本番ビルド上で主要導線、通信失敗、キーボード、表示幅、axe、CSPを検査。既定はChromium |
| `npm audit` と `npm audit signatures` | 開発依存を含む既知の脆弱性と、レジストリ署名・取得できる証明情報 |

直接の `test:integration` は、既に指定のエミュレーターが起動している場合に限ります。各テストでエミュレーターのデータを消去するため、開発用のセッションと共有しないでください。CIは [verify.yml](../.github/workflows/verify.yml) でNode.js 24・26の両方を検証し、26系では3ブラウザーで実行します。ビルドやテストから本番へ配信する処理はありません。

## mainと自動配信

常設ブランチは `main` です。GitHub Actionsは `main` へのプッシュとプルリクエストで実行されます。VercelのGit連携はGitHub Actionsと独立して動くため、自動配信を設定している場合はプッシュ前に[本番の移行手順](FIREBASE_GUIDE.md)を確認してください。
