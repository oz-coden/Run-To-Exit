# 構成と責務

## SDK の利用範囲

Simpludify の [npm 配布版](../README.md#開発環境)を使う。Web と Core は 0.6.0、UI は 0.2.0、Network は 0.1.2、Pointer・Session・Simulation は 0.1.1、その他の機能別パッケージは 0.1.0 に固定する。盤面は Grid と Pathfinding、再生は Simulation と History、外部入力は Validation と Persistence を使う。Network と Session を利用する協力プレイの検証はゲームの起動経路から独立させている。

モデルは Node でも実行でき、DOM、PixiJS、描画の初期化を必要としない。Web は Game の非同期起動、シーン、描画、ブラウザ入力を担当する。エラー通知は Game のロガーから購読する。

| ファイル | 責務 |
| --- | --- |
| `src/model.ts` | モデルの公開窓口 |
| `src/model/types.ts`, `stage.ts` | データ型、ステージ検証、初期状態と索引 |
| `src/model/commands.ts`, `routing.ts` | 命令と条件、経路と通行規則 |
| `src/model/advance.ts`, `events.ts` | 1ステップの確定と失敗、ログ |
| `src/model/movement.ts`, `occupancy.ts`, `doors.ts` | 移動候補と衝突、占有位置、扉の信号と開閉 |
| `src/model/snapshots.ts`, `run.ts` | 変更した行の複製、確定した世界と履歴 |
| `src/plans.ts` | 命令のスキーマ、保存形式、ステージと規則の照合 |
| `src/planning-room.ts` | 二人の編集権限、承認、再接続の検証用管理側 |
| `src/display.ts` | 利用可能な幅・高さに応じた表示モードの選択 |
| `src/stage.ts` | オリジナルの地形・設備・人物と検証済み攻略例 |
| `src/board.ts` | Tilemap、SpriteSheet、人物ActorとComponent、補間、PointerEventとScene所有のAction入力 |
| `src/main.ts` | Game の起動、エラー表示の接続、終了 |
| `src/timeline.ts` | 行動単位の参照・編集、命令の再構成、履歴の再計算 |
| `src/ui/timeline.ts` | 5ステップ単位の表示、行動の選択と置換 |
| `src/audio/cues.ts`、`effects.ts` | 波形の生成、イベントの優先順位、音量とシーンに属する音源 |
| `src/playback.ts` | StepClock と実行中の Run の所有、再生・停止・巻き戻し |
| `src/ui/puzzle-screen.ts` | 画面の組み立て、レイアウト、全画面制御、Scene への接続 |
| `src/ui/map-panel.ts` | 盤面領域、再生ボタン、実行結果 |
| `src/ui/command-form.ts` | 命令入力と検証、マップからの座標指定 |
| `src/ui/command-editor.ts` | 下書き、保存、命令の編集、実行計画との差分と強調表示 |
| `src/ui/execution-plan.ts` | 固定した実行計画の閲覧とログに対応する命令の強調 |
| `src/ui/log-panel.ts` | ログの絞り込み、ページ移動、イベント選択 |
| `src/ui/help.ts`、`src/ui/widgets.ts` | 操作説明、共通の表示部品 |
| `src/assets/*.svg` | 独自に作成したタイルと人物の図形 |
| `tests/unit` | Nodeでの世界更新検証 |
| `tests/e2e` | プレイヤーの操作による本番バンドル検証 |

## 計画と世界の所有権

編集用 `draft` はプレイヤーが変更できる。`startRun(stage, draft, seed)` はdeep copy/freezeしたステージと計画を持つ新しい実行を生成する。世界の初期状態、最後に確定した状態、成功したステップ履歴、成功/失敗ログを分離する。`advance` は候補にだけ変更を加え、失敗時は受け取った状態そのものを返す。`stepRun` は再生用の Run を更新する。ステージを固定した後、地形と設備の索引を再利用する。移動先はステップ単位で集計し、占有位置の索引は移動と脱出に合わせて更新する。ログは通常と重要イベントのリストに追記し、不変の World と各ログの長さを履歴に記録する。`rewindRun` は古いログの末尾を切り詰める。

### 続きの編集

`Playback` は進行中の実行と独立した編集領域を持つ。編集開始時に残りの命令を複製する。画面は通常の下書きを退避し、実行時間を止めて編集領域を表示する。1歩ずつの表示は連続した命令から必要な範囲だけを読み取る。経路が決まっていない区間では時刻を推測しない。

`SnapshotHistory` には直近201状態を記録する。範囲外への移動と変更の確定時に、固定したシードと計画から指定時刻まで再計算する。計算量は再生するステップ数に比例する。計画の変更時は命令番号、進行量、経路、ログの整合を取り直し、人物と設備の照合に成功した後で新しい実行へ切り替える。再計算の途中では画面更新や音の再生を行わない。変更なしの確定、取り消しでは再計算しない。

短い効果音6種類は初回利用時にモノラルの Float32Array（32 kHz）として生成し、`context.assets.createPcm` で登録する。シーン内では音源を再利用し、ハンドルと再生はシーンが所有する。波形の生成や音量設定を実行結果の判定に使わない。

## Simpludifyとゲーム時間

Gameの `scene('puzzle', setup)` でマップ、Actor、Canvas UI、購読、描画更新を所有する。`await game.run('puzzle')` の成功後に再生操作を有効化する。Worldの初期化と再実行はモデルを交換するため、シーン全体を作り直す必要がない。E2Eは、公開APIの `game.changeScene("puzzle")` でSceneを作り直し、古いUIと入力が解放されることを確認する。

Scene の onUpdate が StepClock に秒数を渡す。1倍速では0.65秒ごとに1ステップ進む。秒数の蓄積から整数世界ステップを順に要求し、その前後を `Scene.presentationTweens` の公開 `Tween.bind` と `Easing.InOutCubic` で補間する。TweenはBoardの表示進捗だけを書き換え、Worldには触れない。速い手動操作や再実行で補間を置き換える際は旧Tweenをfinishして終端を揃える。Scene破棄時はTweenも解除される。世界更新に実フレーム時間は入らない。ゲームの一時停止はこの要求を止め、描画や命令編集を継続する。エンジン全体をpauseする必要はない。

世界ステップはゲーム固有の整数時間なので、Sceneの秒単位Timerに設備予約を置かない。Timer APIは所有者付きの演出には使えるが、今回の扉予約はWorld内のシリアライズ可能なデータである。画面の更新は `stepRun` が返した確定済みRunだけを読み、設備判定の途中には割り込まない。

`Board` はScene所有のTilemap、Actor、Transform、Renderableを用い、地形と人物を表示する。閉じた扉や占有の判定はCollisionWorldではなく整数モデルが担当する。連続座標のSolid補正はパズル規則に不要。画面を組み立てる `createScreen` がCanvasのFlexレイアウトでWorld用の非対話領域を確保し、公開APIの `game.bindViewport(ui, region)` でViewportへ接続する。ヒントの折り返しやリサイズへの追従とScene破棄時の解放はSDKが担当し、Board固有のResizeObserverやHUDの固定高さを持たない。PointerClickのworld座標をTilemap.worldToTileへ渡す。

人物選択、再生操作、命令フォーム、ログ、ヘルプはCanvas UIを使う。入力欄と選択ポップアップのDOMはSDKが所有し、ゲームはHTML要素やネイティブ入力イベントを組み立てない。マップの矢印・Enter / Space入力も `context.actions` と `onPressed` にまとめる。Canvasの操作にフォーカスしている間、またはマップを隠した狭幅タブでは対象マスを動かさない。

命令行は再生中と末尾追加時に同じノードを保ち、削除・並べ替えで再構築した場合だけ残る操作へフォーカスを戻す。ログは80件単位のページとCanvasScrollを組み合わせ、全履歴を参照できるまま画面ノード数を抑える。選択したログは実行時の固定計画を基準にし、編集後の同番号の別命令を誤って強調しない。

[表示領域](display.md)に応じ、マップと命令を並べるかタブで切り替える。表示モードの変更は Web の observeLayout から受け取る。World用スロットの祖先は背景でマップを覆わない。

Sceneを作り直すと画面状態とノードも新しく生成する。Sceneの非アクティブ化でフォーカスを解放し、Action、ポインター、画像、Tween、ネイティブミラーの破棄はSDKへ委ねる。HMR時と明示的な埋め込み解除時には `game.dispose()` を使う。下書きは明示操作で localStorage に保存できる。

Canvas UI の見出し、状態、入力エラーは SDK のセマンティックミラーを通じてブラウザに公開する。タイムラインでは各マスの記号と読み上げ名を分け、人物、巻き戻しを反映したステップ番号、1回分の行動、選択状態を伝える。読み上げと実機 IME の検証範囲は [移行報告](work-reports/2026-11-02-canvas-ui.md) を参照。

## ビルドと配信

Viteはnpm SDKのESM配布物と公開エントリから読み込まれるCSSをバンドルする。baseは `/Run-To-Exit/`、画像は `new URL(..., import.meta.url)` で解決する。外部フォント・CDN・実行時APIを使わず、静的distだけで動く。起動ルートは1つなのでクライアントルーターやSPA用404変換は不要。

ロックされた実行依存のライセンス文面と一覧をdistへ生成する。`@pixi/colord` パッケージに不足する文面は、`third-party/colord/LICENSE.md` の固定文面で補う。Simpludify自身のMITライセンスはnpmパッケージのLICENSEを使用する。

## 表示領域

画面サイズに応じた配置と全画面の処理は [画面サイズ・回転と全画面表示](display.md) を参照。


## 経路と表示の更新コスト

自動移動の開始時に経路を決め、確定済みの全ステップで同じ読み取り専用配列を共有する。`progress` は次に読む座標の添字であり、巻き戻すとその時点の添字に戻る。各ステップで次のマスの通行可否と同時移動の衝突を再判定する。外部から渡された未確定の World はコピーしてから処理する。

人物と扉の配列はステージの登録順を保つ。処理順だけを人物 ID 順に固定する。盤面は開閉に変化があった扉だけを更新する。再生中は命令行を再構築せず、強調対象を更新する。ログは表示中のページに追記し、巻き戻しやフィルター変更時に再構築する。

## 状態の共有と更新コスト

`DraftList` は確定済みの配列を入力とし、最初の書き込みで要素の参照を浅く複製する。変更した行だけを複製し、確定時に凍結する。変更がなければ配列自体も共有する。変更した配列の参照コピーには要素数に比例するコストが残る。入れ子の値は読み取り専用で、変更する場合は新しい値に置き換える。

固定計画の再生では命令を終えた人物を次の実行対象から外す。脱出までは占有判定に残る。ステージの配線から操作対象の扉を引き、発効する予約と開放中の扉を処理する。占有位置の索引は最新の世界に引き継ぎ、巻き戻しや分岐で必要になったときに再構築する。索引は保存データに含めない。外部入力を受ける `advance` は同じ世界に異なる計画を渡せるため、前回の実行対象を流用しない。
