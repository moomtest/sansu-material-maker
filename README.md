# sansu-material-maker
小学校の算数教材作成ツール

# 算数教材メーカー（iPad向け PWA）

教科書画像は端末内でのみ処理。元の学校図書5年下PDF（178ページ、122738182 bytes）専用の軽量JPEG抽出方式。別版のPDFには対応しない。教科書PDFをリポジトリやWebサーバーに置かないこと。

## 開発
Node.js 22 で `npm run check` → `npm test` → `npm run build`。外部npm依存なし。`python -m http.server 8080 --directory dist` で動作確認。`app/` に機能別モジュール、`test/` にテスト、`scripts/` にビルド処理。distは許可リストのファイルのみ。

## GitHub Pages 公開
新規リポジトリを作り、このZIPの中身（隠しファイルを含む）をmainにコミット。Settings → Pages → Source: GitHub Actions。ActionsからTest and deploy Pagesを実行。公開URLをSafariで開く。公開リポジトリには教科書PDF・児童情報・秘密情報を含めない。学校の業務端末での利用可否は校内規則を確認。

## iPad
Safariの共有→ホーム画面に追加。ホーム画面から起動しファイルアプリ内の元PDFを選ぶ。必要なら端末内に登録。Pencilで囲み、四隅で調整して教材追加。印刷形式を選び①PDF準備→②共有・保存→ファイルに保存。PDF共有に失敗した場合は直接開く・ダウンロード・画像の代替手段。ブラウザの保存容量やデータ消去により教科書は再登録が必要な場合あり。iPad実機確認は必要。

## 今後
PDF.jsによる汎用PDF対応、TypeScript化、Viteによるバンドル、Playwright CIは依存ライブラリを取得できる環境で段階導入。現在はES ModulesとNode標準テスト、GitHub Actionsを使用。Vercel・Supabase不要。


## 複数ページPDF
「すべての図をPDFにまとめる」をオン（初期設定）にすると、追加した順にすべての図を1つのPDFに出力します。異なる図を1枚にまとめる設定がオフの場合は、各図を用紙ごとに選択した面数で複製します。オンの場合は異なる図を順番に並べ、用紙に収まらない図は次ページに続きます。印刷プレビューの矢印で各ページを確認できます。オフにすると選択した1図だけを出力できます。
