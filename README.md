# プロペラエース

上層・中層・下層の 3 つの高さがある空で撃ち合う、プロペラ戦闘機の対戦ゲーム。1〜8 人（足りない席は CPU）、1 回 5 分。チーム戦・個人戦のほか、小島と前線基地の空を取って（制空権）から相手の首都を爆撃する「首都陥落戦」（10 分）がある。機種と部品（エンジン・装甲・燃料タンク・兵装・特殊装備・爆弾）をえらべる。積みかさね絵（sprite stacking）のドット絵。仕様は [docs/game-design.md](docs/game-design.md)。

## 動かす

```bash
npm install
npm run build && npm start          # http://<このマシン>:8798
```

ターミナルを閉じても動かしておくときは `./server.sh start`（ビルドしてから裏で起動。ログは `data/server-8798.log`）。止めるのは `./server.sh stop`、コードを変えたあとは `./server.sh restart`、ほかに `status`・`log`。

開発中は `npm run dev`（画面 :5185、サーバ :8798、保存すると自動で反映）。

AI を使うのは、結果の画面の「司令部からのひとこと」だけ（マギんちゅの Ollama コンテナ 127.0.0.1:11434 の `gemma4:12b` を共有する）。Ollama が止まっている・5 秒たっても返らないときは、用意した文を出すので、なくても遊べる。

## 確認

```bash
npm test
npm run typecheck
```

## 構成

- `packages/shared` — 動きの計算（`sim.ts`。数字は先頭にまとめてある）、CPU の動かし方（`cpu.ts`）、機種と改造（`loadout.ts`）、地図（`map.ts`）、送り合うものの型（`protocol.ts`）
- `packages/server` — 部屋と WebSocket（`room/`）、戦績（`db.ts`、SQLite）、ひとこと（`comment.ts`）。進行はサーバが持ち、1 秒に 30 回計算して 20 回送る
- `packages/client` — 画面（React）。対戦の画面は `game/Game.tsx`、模型は `stack/models.ts`

設定は環境変数で変えられる: `PORT`、`GAME_DATA_DIR`、`OLLAMA_URL`、`LLM_MODEL`、`LLM_CONCURRENCY`、`PORTAL_URL`、`GAME_SECONDS`（対戦の長さ。ためすときに短くできる）（`packages/server/src/config.ts`）。

## ゲームラボ（../games-portal）との連携

- ゲームラボに入っている人は、その名前を引きつぐ（`packages/server/src/portal.ts`、`/api/portal/me`）
- `/api/portal/activity` は、部屋が 1 つでもあるあいだ `active: true` を返すので、ゲームラボからオンデマンドで動かせる
- 戦績（`data/prop-aces.db`）は、ゲームラボのプレイヤー ID（`uid`）ごとに残す。ゲームラボに入っていない人のぶんは残らない
- 登録は `../games-portal/games.json`（id は `prop-aces`、ポートは 8798）
