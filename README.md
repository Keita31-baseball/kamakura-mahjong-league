# 麻雀ポイント集計

月別・大会別など複数のランキングページを作り、5人以上のメンバー登録、半荘入力、順位、ウマ、オカ込みのポイント、累計順位表を出すWebサイトです。

閲覧は誰でもできます。メンバー追加、半荘追加、履歴削除、設定変更は管理パスワードが必要です。

## Cloudflare Pages

1. GitHubにこのフォルダを置きます。
2. Cloudflare Pagesでリポジトリを選びます。
3. Build command は空欄、Output directory は `.` にします。
4. Cloudflare D1でデータベースを作成します。
5. PagesのSettingsからD1 bindingを追加します。
   - Variable name: `DB`
   - D1 database: 作成したデータベース
6. PagesのSettingsからEnvironment variableを追加します。
   - Variable name: `ADMIN_PASSWORD`
   - Value: 管理者用パスワード
7. デプロイします。

## 計算ルール

- デフォルトは 25,000 点持ち、30,000 点返しです。
- ウマは `+20 / +10 / -10 / -20` です。
- 1位にオカとして `(返し点 - 基準点) * 4 / 1000` を加算します。
- 点数合計が 100,000 点でない半荘は追加できません。
