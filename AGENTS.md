# AI レビュー結果の連携

afg の実行を管理するエージェントは、独立レビューを `autonomous.py review` に記録したら、成功・不合格の両方を次の手順で GitHub に報告する。作業担当者は自分の変更を承認しない。

メインの作業ツリーで、PR 番号を指定して実行する。PR ブランチのスクリプトは使わない。

```bash
git fetch origin main &&
git show origin/main:.github/scripts/report-review.mjs | node --input-type=module - 7 --publish
```

例の 7 は対象の PR 番号に置き換える。確認のみなら `--dry-run` を使う。結果はコミット単位で公開され、成功時にはほかの条件も揃えば GitHub Actions がマージキューに投入する。投稿できなかった場合はその旨を報告する。手動で成功扱いにしない。
