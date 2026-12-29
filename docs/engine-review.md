# Simpludify 公開 npm SDK の利用レビュー

## Web 0.11.1 と盤面描画

`Tilemap` に `width`、`height`、`get(x, y)` を持つデータ源を渡せるため、表示用の一時的な Grid を省ける。人物の選択枠と衝突マスの強調には `Box` を使う。各辺は位置と見た目だけを持ち、当たり判定には参加しない。

施設図と盤面には `renderMode: "event-driven"` を使う。静止中は更新を休止し、再生中だけシーンに連続更新を要求する。手動で1手進めたときや再生を停止した直後は、表示用の Tween が移動の終端まで描画を続ける。人物の選択やログからのマスの強調、セーブの切り替えなど、HTML の操作で盤面が変わる場合は `requestRender()` で描画を予約する。

操作欄の文字は HTML で表示するため、Canvas の画素密度の上限とは独立に拡大できる。盤面の親要素に `aspect-ratio: 10 / 7` と `--s-min-height: 0` を設定し、SDK の描画領域を親要素に合わせる。

## Web 0.6.0 導入時のタイムライン編集と効果音

### ボタンの表示と読み上げ

`CanvasButton` の `text` を短い記号に保ち、`accessibleName` には操作の対象を含める。命令欄の「→」は「右へ1歩」、タイムライン上の同じ記号は「A、ステップ2、右へ1歩」となる。繰り返す移動や待機も1回分を示す。選択・編集時は `setAccessibleName` で既存の要素を更新する。行の並べ替えと削除では読み上げ名に命令番号を含める。

### 効果音の登録

ゲーム側で合成した 32 kHz の PCM を `context.assets.createPcm` に渡す。Web 0.5.2 で必要だった WAV 書き出し、Blob URL の生成と破棄、再デコードを省ける。初回の登録後はシーン内で再利用する。ユーザー操作による音声の有効化、音量グループ、同時発音数、所有者の破棄による停止は Web が扱う。

### ゲームに残す処理

履歴の保持には既存の `SnapshotHistory` を使う。行動への分割、経路未確定時の表示、確定した動作からの命令の作り直し、衝突からの再開はゲーム規則に依存する。履歴の外を指定した場合の再計算も当面はゲームが担当する。

---

## 旧版の適用記録

対象: **`@simpludify/core@0.1.2` / `@simpludify/web@0.1.2`**。通常依存は公開npm SDKに固定し、未公開の汎用改善は候補tarballを別ディレクトリに導入して検証する。

## 利用結果と責務

Grid、Tilemap / SpriteSheet、Actor / Transform / Renderable、Game / Scene、CanvasButton / Row / Column / Label / Panel、PointerClick、defineEvent、bindViewport、presentationTweens / Tween.bind / Easing、非同期起動とdisposeを利用する。従来の地形描画と入力は同じ公開APIで移行できた。WebのCore依存は完全固定0.1.2で、ゲーム側のCoreと重複しない。

整数ステップ、同時移動、占有、Conflict時の全体ロールバック、命令スナップショット、経路探索、設備予約、ログはゲームの純粋モデルに残す。物理Collider、秒単位Timer、Tweenに離散世界の規則を担当させない。Tweenは確定済みWorld間の表示だけを補間する。

## Canvas UI全面移行の追加検証

フォーム、ログ、再生操作、ヘルプをCanvas UIへ移した。既存のSelect/TextInput/Scroll/Flex、単一親所有、clear/move/focusで組み立てられるため、ゲーム専用ウィジェットや新しい状態フレームワークは追加しない。

実利用では、非対話ラベルのセマンティックミラー欠落、動的レイアウト直後と同一ノードへの再フォーカス、破棄中のフォーカス対象からの無効化通知が汎用SDKの課題として見つかった。次回SDK候補で修正し、世界モデルは変更しない。詳しい差分、コード量、検証結果と公開条件は[作業報告](work-reports/2026-11-02-canvas-ui.md)にまとめる。

## v0.1.2での改善結果

npmレジストリからCore/Webをv0.1.2へ更新し、World用のCanvasPanelを`Game.bindViewport()`でViewportへ接続する。Board専用のResizeObserverと固定64/96pxの余白計算を除去し、Boardは18行削除・5行追加（正味13行減）となる。Canvas UIの高さを100%とし、World領域は`pointerEvents: "none"`でマップ入力を遮らない。

本番エントリのGameをESM exportとして保持し、ブラウザ検証は実際の公開worldToScreen APIから座標を取得する。Viewportの定数コピーやwindowへの検証専用グローバルは使用しない。整数ステップ、Conflictと命令実行のモデルは変更しない。

## v0.1.1利用時の改善候補（履歴）

以下はv0.1.1移行時に記録した制約と回避策。Viewport連動、配布READMEの整合性、独立スターターはその後のSDK整備で対応した。

### 1. npm向け最小テンプレートと配布READMEの整合性

- 実現したいこと: npm版SDKを固定し、Viteで独立ゲームを開始する。
- 制約: 配布0.1.1のREADMEは「v0.1.0」「配布準備中」「公開確認前」の表記と0.1.0の導入例が残る。パッケージ本体は0.1.1で取得・動作可能だが、初見では利用可能な版を判断しにくい。
- 回避策: package.json、exports、実際のインストール結果を確認して両SDKを0.1.1に完全固定。CSSはWebエントリによる読込を使用。
- 追加価値: 高い。汎用エンジン機能の追加は不要。
- 提案: リリース時にREADMEの版・公開状態を検査し、npm/Vite最小テンプレートにPages base、型検査、dispose、CSSを含める。

### 2. Canvas HUDとWorld Viewportの連動例

- 実現したいこと: 人物選択HUDの下だけをマップ表示・ポインター入力に使う。
- 制約: Canvas UIはCSS寸法、Worldは論理解像度。公開setViewportで実現できるが、HUD高と余白をResizeObserverで共有する必要がある。
- 回避策: Boardが要素サイズを監視し、上64px・下32pxを除くViewportを設定。PointerClickのworld座標をTilemap.worldToTileへ渡す。Scene破棄でObserverを解除。
- 追加価値: 中。まず使用例の充実が適切。
- 提案: CanvasNode.boundsとViewportを接続する公式サンプル、または所有者付きサイズ監視ヘルパー。ゲーム固有のHUD高をCoreへ追加しない。

### 3. Canvas / DOM併用時のフォーカス方針

- 実現したいこと: Canvasの人物選択と、長い命令リスト・日本語フォームをキーボードとタッチで一緒に操作する。
- 制約: Canvasのセマンティックミラーは人物選択を扱えるが、任意のTilemapセルへのキーボード移動や、DOM命令行を再生成した後のフォーカス先はアプリ側で決める必要がある。現SDKにSelectや数値入力があっても複雑な命令編集全体を移す利点は小さい。
- 回避策: マップ本体に限定した矢印キー処理、対象座標のaria-live表示、命令並べ替え・削除後のフォーカス復帰を実装。数値入力とスクロールリストはDOMで維持。
- 追加価値: 中。任意のゲーム規則を扱う巨大なウィジェットより、併用ガイドが有用。
- 提案: CanvasミラーとDOMフォームのTab順序、キー所有権、フォーカス復帰の小さな公式例を用意する。

### 4. 離散世界の表示Tweenを安全に置き換える例

- 実現したいこと: 確定した整数座標間を自然に描画し、手動連打や再実行でも古い演出を残さない。
- 制約: TransformそのものへTweenを適用すると表示と状態の区別が曖昧になる。actorTweenは描画専用チャネルを提供するが、複数人物と脱出フェードを同じ進捗で扱う場合には一つの表示進捗が簡潔。
- 回避策: Boardの表示進捗へ明示的Tween.bindを作り、Scene.presentationTweensで再生。旧Tweenをfinishしてから新しいimmutableな始点・終点を設定し、同じ進捗で人物位置と脱出opacityを描画。所有者はScene。
- 追加価値: 高いが、現公開APIで実現できる。
- 提案: 確定状態を変えない表示補間、即時再実行、Tween置換・破棄を含むターン制サンプル。ゲーム専用の命令VMや競合解決器は不要。

### 5. 再配布ライセンスの組み立て例

- 実現したいこと: 静的ゲームに同梱する実行依存すべてのライセンス文面を生成する。
- 制約: SDKにはMITのLICENSEがあるが、推移依存`@pixi/colord@2.9.6`のnpm配布物にはライセンス本文が含まれていない。
- 回避策: lockfileの実行依存を列挙して本文を連結し、この依存だけ固定MIT文面をthird-partyに保持。SDKソースの保管は不要。
- 追加価値: 中。SDK本体の機能より配布ガイドの課題。
- 提案: npmゲーム用テンプレートにNOTICE生成例を設け、推移依存の不足文面と出典を明示する。
