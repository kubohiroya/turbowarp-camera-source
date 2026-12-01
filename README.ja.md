# TurboWarp Camera Source

<img src="assets/block-icon.svg" alt="" width="48" height="48">

[English](README.md) | 日本語

TurboWarp Camera Sourceは、MediaDevicesのカメラストリームを名前付きで複数のTurboWarp拡張へ共有するcapability拡張です。leaseで起動と停止を管理し、TM、QR読み取り、将来の画像入力が同じ物理カメラを共有する場合も、姿勢認識用とQR/画像認識用で別カメラを使う場合も、`getUserMedia()`の競合を避けます。

**[English guide](https://kubohiroya.github.io/turbowarp-camera-source/)** ·
**[日本語ガイド](https://kubohiroya.github.io/turbowarp-camera-source/ja/)**

## 最小デモ

[TurboWarp Editor](https://turbowarp.org/editor?project_url=https%3A%2F%2Fkubohiroya.github.io%2Fturbowarp-camera-source%2Fsamples%2Fcamera-preview-and-size.sb3) · [SB3](https://kubohiroya.github.io/turbowarp-camera-source/samples/camera-preview-and-size.sb3) · [操作・要件・未検証範囲](samples/README.md)

緑旗は状態表示のみです。**Start**を明示クリックするとカメラ許可を要求し、**Stop**でカメラを解放します。カメラ・HTTPS・許可が必要です。実カメラによる取得・認識・校正の成功は未検証です。自動検証は無音で初期状態と停止を確認しています。

## できること

- `pose`、`qr`、`default`などの名前付きカメラストリームを開始・停止します。
- 1つのライブ`HTMLVideoElement`フレームソースを複数のunsandboxed consumerで共有します。
- 最後のleaseが解放されるまで各ストリームを維持します。
- ブラウザのカメラ許可後にデバイス一覧を取得します。

## 要件と安全性

- TurboWarpの「Run extension without sandbox」
- HTTPSまたはlocalhostなどの安全なコンテキスト
- ブラウザのカメラ許可
- Camera Sourceはカメラフレームをアップロードせず、画像を保存しません。

## セキュリティダイアログの説明言語

この版のビルドでは、既定の英語説明に加えて`Description[ja]`コメントへ日本語の説明を出力します。このメタデータに対応した共通セキュリティダイアログは、Editorが日本語なら日本語の説明を表示し、対応する翻訳がなければ元の説明を表示します。

説明の翻訳は必要な実行モードを変えません。この拡張は引き続き`Unsandboxed: required`です。

## インストール

次のURLをunsandboxed custom extensionとして読み込みます。

```text
https://cdn.jsdelivr.net/npm/@kubohiroya/turbowarp-camera-source@0.26.0/dist/camera-source.js
```

npm hostでは次を使います。

```bash
pnpm add @kubohiroya/turbowarp-camera-source@0.26.0
```

## 最初の使い方

カメラストリームには役割名を使います。同じ`cameraId`を使うconsumerは1つのカメラを共有し、異なる名前は別デバイスへ割り当てられます。

```text
start shared camera [pose] with device ID []
show shared camera [pose] preview flipped [horizontal]
shared camera [pose] frame width
shared camera [pose] frame rate
hide shared camera [pose] preview
start shared camera [qr] with device ID []
shared camera [pose] is running?
stop shared camera [pose]
```

## ブロック一覧

<!-- BEGIN GENERATED BLOCKS -->

- `start shared camera [CAMERA_ID] with device ID [DEVICE_ID]`: 名前付き共有カメラを開始します。
- `start shared camera [CAMERA_ID] requested by this page`: ページのクエリパラメータが指定するカメラを開始します。`cameraDeviceId`は厳密に、`cameraWidth`・`cameraHeight`・`cameraFrameRate`は理想値として要求します。指定がなければ、デバイスを指定しない`start shared camera`と同じです。複数のUSBカメラを使うアプリが、同じoriginの別のアプリ（レンズ校正アプリなど）をそのうち1台のために開くときの指定方法です。
- `start shared camera [CAMERA_ID] from the browser's camera button`: ブラウザ自身のカメラボタンをステージに置き、操作者が答えるまで待って、返ってきたstreamをこのカメラIDで共有します（`getUserMedia`は呼びません）。エディタで開いた`.sb3`のように、作品の上に要素を置くhostが居ない場合のためのブロックです。そのカメラIDがすでにstreamを持つとき——hostが採用したpackaged作品——は、訊き直さずそのstreamに合流します。拒否されても作品は動き続けます。カメラは起動せず、`shared camera error code`は`usermedia-cancelled`になり、`start shared camera`も使えます。要素を持たないブラウザでは`usermedia-unsupported`を報告します。要素はカメラだけでなくマイクも返しますが、そのtrackは共有の前に止めて外すので、誰も聞き取りません。ブラウザ自身の許可画面にマイクが出ることは、将来の`<camera>`要素でなければ変えられません。
- `hide the camera button for shared camera [CAMERA_ID]`: まだ答えを待っているカメラボタンを取り除きます。待っていたスクリプトは続行し、カメラのエラーコードは`usermedia-cancelled`になります。停止ボタンや別の作品の読み込みでも取り除かれます。
- `browser's camera button available?`: このブラウザがカメラボタンの要素（`<usermedia>`、Chrome 151以降）を持つかどうかです。ボタンを出す前に確認し、偽のときは`start shared camera`に落としてください。
- `stop shared camera [CAMERA_ID]`: 名前付き共有カメラを停止し、MediaStreamTrackを解放します。
- `shared camera [CAMERA_ID] is running?`: 指定した共有カメラが起動中かを返します。
- `shared camera [CAMERA_ID] error code`: 直近の開始失敗コードを返します。開始成功後は空文字列です。
- `shared camera [CAMERA_ID] error`: 直近の開始失敗メッセージを返します。開始成功後は空文字列です。
- `shared camera [CAMERA_ID] device ID`: 指定した共有カメラのdevice IDを返します。
- `show shared camera [CAMERA_ID] preview flipped [PREVIEW_FLIP]`: GPU-backed stage previewを表示します。`none`／`horizontal`／`vertical`／`both`から選び、reporterも渡せます。
- `hide shared camera [CAMERA_ID] preview`: ブロックが所有するpreview leaseだけを解放して非表示にします。
- `shared camera [CAMERA_ID] frame width`: 実際のframe幅をpixel単位で返します。
- `shared camera [CAMERA_ID] frame height`: 実際のframe高さをpixel単位で返します。
- `shared camera [CAMERA_ID] frame rate`: 有効なvideo trackのframe rateを返します。
- `refresh camera devices`: カメラデバイス一覧を更新します。
- `camera device count`: 更新済みカメラデバイス数を返します。
- `camera device ID at [INDEX]`: 1始まりの位置でカメラdevice IDを返します。
- `camera device label at [INDEX]`: 1始まりの位置でカメララベルを返します。
- `register camera profile [PROFILE_JSON]`: 内部校正プロファイルを検証して登録します。校正アプリが書き出すROSの`camera_info` YAML（`turbowarp_camera_source`の項目付き）と、`twcs/camera-intrinsics`のJSON、旧`twrmc/camera-calibration`のJSONを受け取ります。
- `register camera profile [PROFILE_JSON] as [CAMERA_ID]`: 文書が持つcamera IDを指定したIDへ置き換えてから検証し、登録します。校正アプリで`default`として解いたプロファイルを`pose`として使う場合などに使います。camera profile errorの扱いは通常の登録ブロックと同じです。
- `forget camera profile for [CAMERA_ID]`: 登録済みプロファイルを破棄します。
- `camera [CAMERA_ID] is calibrated?`: プロファイルが登録されているかを返します。未登録は正常な状態です。
- `camera profile JSON for [CAMERA_ID]`: 登録された文書を`twcs/camera-intrinsics`のJSONで返します。表示や保存用であって、投影に使う数値ではありません。ファイルとして渡すには`camera profile YAML`を使います。
- `camera profile YAML for [CAMERA_ID]`: 登録された文書をROSの`camera_info` YAMLで返します。ファイルへの書き出しやQRコードにはこの形を使います。標準の部分はROSやOpenCV系のツールがそのまま読み、`turbowarp_camera_source`の項目に適合判定に要る校正日時と撮影条件が入ります。
- `camera profile error`: 直近の登録失敗のコードを返します。成功後は空文字列です。
- `camera profile error detail`: 直近の登録失敗の位置と理由を返します。
- `camera profile compatibility for [CAMERA_ID]`: `compatible`／`incompatible`／`undetermined`を返します。
- `camera profile compatibility detail for [CAMERA_ID]`: 判定を決めた項目の理由を返します。
- `camera profile adaptation for [CAMERA_ID]`: 現在のフレームサイズへ読み替えられたか（`exact`／`scaled`／`unavailable`）を返します。
- `camera intrinsics JSON for [CAMERA_ID]`: 現在のフレームに適合済みの内部行列を返します。適合していなければ空文字列です。
- `camera conditions JSON for [CAMERA_ID]`: カメラが今報告している撮影条件を返します。
- `camera conditions generation for [CAMERA_ID]`: 幾何に影響する条件が変わるたびに増える整数を返します。frame rateでは動きません。
- `save camera profile for [CAMERA_ID] to browser storage`: そのカメラに登録済みのプロファイルを、このoriginのブラウザストレージ（IndexedDB）へ保存し、同じoriginの他ウィンドウへ通知します。書き込み完了まで待ちます。結果は`saved`／`no-profile`／`unavailable`です。
- `restore stored camera profile for [CAMERA_ID]`: 保存済みプロファイルのうち、現在のカメラ構成に`compatible`な最新のものをこのcamera IDで登録します。fail closedで、`undetermined`や`incompatible`なものは登録せず、既存の登録にも触れません。結果は`restored`／`none`／`incompatible`／`undetermined`／`unavailable`です。
- `restore stored camera profile calibrated on the device of [CAMERA_ID]`: `restore stored camera profile`と同じですが、このカメラが今動いているデバイスで校正したプロファイルだけを候補にします。同じ型番のカメラどうしで校正を取り違えません。device IDはブラウザストレージと同じくoriginとブラウザのプロファイルごとです。カメラが動いていなければ`undetermined`、`none`のときは他のデバイスのプロファイルが何件あったかを説明に含めます。
- `bind camera profile for [CAMERA_ID] to its current device`: 登録済みプロファイルに、このカメラが今動いているデバイスを記録します。ファイルから読んだものなど、操作者がこのカメラのものと指定したプロファイルのためのブロックです。現在のカメラに`compatible`なときだけ記録し、そうでなければ何も変えません。記録を残すには続けて保存します。
- `camera profile for [CAMERA_ID] belongs to its current device?`: 登録済みプロファイルが、このカメラが今動いているデバイスで校正された、または結び付けられたものかを返します。
- `stored camera profile result for [CAMERA_ID]`: そのcamera IDで直近に行った保存または復元の結果を返します。未実行なら空文字列です。
- `stored camera profile detail for [CAMERA_ID]`: 直近の保存・復元の説明を返します。保存・復元したプロファイル、またはどの保存済みプロファイルもカメラに適合しない理由です。
- `stored camera profiles generation`: このウィンドウまたは同じoriginの他ウィンドウでプロファイルが保存されるたびに増えるカウンタです。プロジェクトを読み込んでも戻りません。

<!-- END GENERATED BLOCKS -->

## 実行時API

他のunsandboxed拡張は`Scratch.vm.runtime.ext_kubohiroyacamerasource`を参照できます。

```js
const poseLease = await cameraSource.acquireCamera({
  owner: "tm",
  cameraId: "pose",
  deviceId: poseDeviceId,
});
const qrLease = await cameraSource.acquireCamera({
  owner: "zxing",
  cameraId: "qr",
  deviceId: qrDeviceId,
});
const previewLease = await cameraSource.acquireCamera({
  owner: "camera-preview",
  cameraId: "pose",
  preview: true,
  mirrored: true,
});
const frame = qrLease.getFrameSource();
await previewLease.release();
await qrLease.release();
await poseLease.release();
```

consumerが`MediaStream`を既に持っている場合は`adoptCamera()`を使います。`<usermedia>` capability
elementで取得したもの、別フレームから渡されたもの、テスト用の作りものでも同じです。Camera Sourceは
それを`cameraId`のもとで共有し、どのconsumerも同じ`getFrameSource()`から読みます。

**採用したstreamのtrackをCamera Sourceは止めません。** 最後のleaseを解放するとセッションは終わり、
streamはdetachされます。カメラを使い終えたときに止めるのは呼び出し側です。trackの停止は取り消せず、
同じstreamを見ているほかのconsumer全員からフレームを奪うので、それが正しいときを知りうるのは
streamを開いた側だけです。自分で取得したstreamは従来どおりCamera Sourceが止めます。

```js
if (typeof cameraSource.adoptCamera === "function") {
  const hostLease = await cameraSource.adoptCamera({
    owner: "app-shell",
    cameraId: "pose",
    stream: streamTheHostAlreadyHolds,
  });
  const frame = hostLease.getFrameSource();
  await hostLease.release();
}
```

このメソッドはfeature detectしてください。このsurfaceはversionではなく形で絞られるため、現行の宣言に
対してコンパイルしたconsumerが、それより前のビルドに出会うことがあります。既に別のstreamが動いている
`cameraId`へ2つめを採用しようとすると拒否します。呼び出し側に他人のフレームを返すと、自分のstreamが
使われていると誤解させるためです。同じstreamをもう一度採用した場合はそのセッションに参加します。

`preview: true`を指定したleaseは、GPU-backed stage previewを利用します。専用video skinは共有
`HTMLVideoElement`を`texImage2D(video)`でアップロードし、preview drawableのX scaleで左右反転します。
`drawImage()`、`getImageData()`、CPUでのフレームピクセル走査は行いません。既定値は`false`で、同じ
カメラの最後のpreview leaseが解放されるまで表示を維持します。
複数のpreview leaseが同じカメラを共有する場合、1つ以上の有効なleaseが`mirrored: true`を要求している間は
previewを左右反転します。

TurboWarp作品からは`show shared camera ... preview`と`hide shared camera ... preview`ブロックで同じ
表示経路を操作できます。showブロックが所有するpreview leaseはcamera IDごとに1つだけです。同じ設定で
繰り返し実行してもleaseやdrawableは増えず、`MIRRORED`を変更した場合は既存camera sessionを維持したまま
leaseを置換します。`MIRRORED`には`true`または`false`など、TurboWarpがbooleanとして解釈できる値を指定します。
hideはブロック所有の表示leaseだけを解放するため、ほかのブロックや拡張が所有する処理用leaseは継続します。
名前付きcameraの停止、作品の停止・再読込、runtime disposeではブロック所有resourceをすべて解放します。

frame widthとheightは、video elementが現在受信している寸法を優先し、最初のframeより前はvideo track設定を
fallbackとして使います。frame rateは有効なvideo track設定を返します。cameraが未起動の場合、またはブラウザが
値を提供しない場合、これら3つのreporterは`0`を返します。

`frame.element`はpreviewを左右反転した場合も未加工の`HTMLVideoElement`です。そのためWebGPUや
WebCodecsのconsumerは、CPU canvasやpreviewを経由せず、同じsourceを
`GPUQueue.copyExternalImageToTexture()`や短時間だけ保持する`VideoFrame`へ渡せます。consumerが生成した
`VideoFrame`はconsumer自身が`close()`する必要があります。

この表示経路は明示的なCPU readbackを避けますが、end-to-endの完全なzero-copyは保証しません。ブラウザ内部の
色変換やGPU転送が発生する可能性があります。またpreviewはprivateかつnoninteractiveで、表示専用です。
Scratchのtouchingまたはcolor sensing用の画像sourceとしては扱いません。

`cameraId`は`pose`や`qr`のような作品内の役割名です。`deviceId`を指定すると、その役割をブラウザが公開する特定のカメラデバイスへ割り当てられます。各カメラは最後のleaseが解放されるまで維持されます。

### ステージに合わせたカメラ映像の回転

カメラを取得する前に、Camera Source の実行時APIへ `setCameraFrameRotation?.('pose', angle)` を呼び出します。角度は、ブラウザーの映像をステージの座標に合わせるために必要な時計回りの度数です。撮影開始後に回転する場合は、初期角を `0` にしておきます。撮影中の角度変更でも同じ video 要素を使い続け、認識、プレビュー、静止画に反映されます。`null` で角度を0度に戻し、次回からカメラの映像を直接受け取れます。校正には直接取得した映像を使います。 [ホスト側の設定](docs/shared-camera-controls.md#ステージに合わせた映像の回転)

### 静止画の取得

画素ではなくファイルが欲しいconsumer——アセット管理、ダウンロード、最新フレームを配るサーバ——は、leaseに
1枚求められます。画像を自分で処理するconsumerは、encodeを挟まず`frame.element`を読んでください。

```js
if (typeof lease.captureFrame === "function") {
  const shot = await lease.captureFrame({type: "image/jpeg", quality: 0.8, maxWidth: 1280});
  // shot.bytesはUint8Array。shot.type・shot.width・shot.height・shot.capturedAtがそれを説明します。
}
```

`adoptCamera()`と同じ理由でfeature detectしてください。この面はversionではなく形で狭めているので、現在の宣言
でcompileしたconsumerが、このメソッドより古いbuildに出会うことがあります。

leaseが既に持っているstreamから描くので、2つ目のカメラを開くことはありません。sessionについても何も変えず、
1枚も取らなかった場合と同じようにleaseを解放できます。`type`の既定は`image/jpeg`。`quality`は0〜1へ丸めますが、
そもそもqualityでなかった値は、ブラウザの既定でencodeせずに拒否します。`maxWidth`・`maxHeight`は上限で、
アスペクト比は保たれ、厳しい側が決め、**フレームを引き伸ばすことはありません**——640 pxのフレームに4000 pxを
求めるのは、存在しない細部を求めることです。要求したtypeをencodeできないブラウザは失敗ではなくPNGを返すので、
typeを照合し、違っていれば誤った名前で渡す代わりに報告します。

**取得される静止画はカメラが撮ったそのものです。** `previewFlip`は描画上の選択であり、適用しません。
プロファイルのintrinsicsは撮影された画像を記述するので、黙って左右反転した静止画は、同じカメラで解いた全ての
校正と食い違い、しかもその食い違いが見えません——左右反転した部屋の写真は、部屋の写真に見えます。操作者が見て
いたものが欲しい場合は`flip`で求め、それが何だったかは`frame.previewFlip`で分かります。

ここにHTTP・アセット・保存の概念は入りません。10秒ごとのライブカメラは外側で組み立てます。

```js
const lease = await cameraSource.acquireCamera({owner: "live-camera", cameraId: "live"});
const timer = setInterval(async () => {
  const shot = await lease.captureFrame({type: "image/jpeg", quality: 0.7, maxWidth: 1280});
  await assets.replace("live-camera", shot.bytes, shot.type);   // 最新フレームを保持する何か
}, 10_000);
// clearInterval(timer); await lease.release();
```

あとは保持側が配ります——`turbowarp-http-server`が`GET /camera/image.jpg`に答える、ダウンロードさせる、
アップロードする——が、そのいずれもCamera Sourceは知りません。

### 校正プロファイル

内部校正プロファイルの契約は本拡張が持つが、**プロファイルを作ることはしない**。チェスボード校正も、操作者が貼り付けたJSONも、将来の別方式も、検証を通る文書の生産者というだけで、ここからは区別できない。

**プロファイルはカメラの投影の仕方を述べるもので、どこに立っているかは述べない。** 共通world座標での姿勢は配置を解く拡張の責務で、両者を1つの文書に混ぜたことが、従来の`twrmc/camera-calibration`形式を出自のアプリ以外で使えなくしていた。旧文書は読めるが、その姿勢は配置として再公開せずに捨てる。

**プロファイルを自分でスケールせず、内部行列を要求すること。** 校正時と違う解像度で届く場合、必要な計算は何が起きたかで変わる。単純な縮小なら`fx`・`fy`・`cx`・`cy`を比率倍するが、cropなら焦点距離はそのままで主点が平行移動する。trackの`resizeMode`を見られるのは本拡張だけなので、両者を区別できるのも本拡張だけ。**利用側がそれぞれ推測すれば、それぞれ違う推測をし、同じカメラがどの拡張から尋ねたかで違う幾何を返すことになる。** `camera intrinsics JSON`は現在のフレームに適合済みの数値を返し、cropやアスペクト変更で主点を置けない場合は空文字を返す。

**フレームの撮影時刻。** カメラがフレームを1枚表示すると、`getFrameSource()`は`frameTime`も返す。`timestampUs`はページの単調時計でのUnix epochからのマイクロ秒、`source`は`requestVideoFrameCallback`の`captureTime`なら`capture`、ブラウザが`presentationTime`しか報告しなければ`presentation`、`presentedFrames`は使用済みのフレームと新しいフレームを見分けるための番号である。同じページのカメラは同じ時計を共有するので、フレームをそのまま並べて比べられる。ほかのコンピュータとは同期していない。時刻はframe sourceを取得した時点で表示されていたフレームのものなので、画素を読む直前に取得すること。無いときは不明であって、現在時刻ではない。

**プレビューの反転は映像の回転後に適用します。** `getFrameSource()` が返す `previewFlip` は、ステージ上の表示にオーバーレイを揃えるときに使います。プレビュー上の座標を共有フレームに使う場合は、表示の反転を戻します。校正ではカメラから直接取得した映像の座標を使います。`horizontal` は `cv::flip(…, 1)`、ffmpegの `hflip`、CSSの `scaleX(-1)` と同じ左右反転です。

**契約は書き写さずimportすること。** 型は専用のentry pointとして公開してある。

```ts
import {readCameraSourceRuntime} from "@kubohiroya/turbowarp-camera-source/runtime";
import type {CameraFrameSource, CameraLease} from "@kubohiroya/turbowarp-camera-source/runtime";
```

このmoduleはlogicを持たず拡張本体を引き込まない。手書きの写しは何とも照合されないので、こちらの形が変わっても利用側のリポジトリでは型検査が通り続け、ブラウザで実行したときに壊れる。

**「判定できない」は「適合する」とは別の答え。** 適合性は`compatible`／`incompatible`／`undetermined`の3値で、不明が`compatible`へ格上げされることはない。プロファイルが現在の構成に適合していない限り内部行列は渡さない。渡してしまえば、利用側は別の構成の数値で投影し、**もっともらしく間違った幾何**を得ることになる。

### 校正ファイル

PCの外へ出る校正（ファイルやQRコード）は、ROSの`camera_info` YAMLで書く。ROSの`camera_calibration_parsers`が読み書きする形式で、OpenCV系の処理、ROS／ROS 2のドライバ、SLAMツールがそのまま読める。`camera profile YAML for [CAMERA_ID]`は登録済みのプロファイルをこの形で返し、`register camera profile`はプロファイルJSONと同じようにこれを読む。

```yaml
image_width: 1280
image_height: 720
camera_name: stage-left
camera_matrix:
  rows: 3
  cols: 3
  data: [940.25, 0, 639.5, 0, 939.5, 359.5, 0, 0, 1]
distortion_model: plumb_bob
distortion_coefficients:
  rows: 1
  cols: 5
  data: [-0.32, 0.11, 0.0002, -0.0003, -0.018]
rectification_matrix:
  rows: 3
  cols: 3
  data: [1, 0, 0, 0, 1, 0, 0, 0, 1]
projection_matrix:
  rows: 3
  cols: 4
  data: [940.25, 0, 639.5, 0, 0, 939.5, 359.5, 0, 0, 0, 1, 0]
turbowarp_camera_source:
  schema: "twcs/camera-intrinsics"
  version: 1
  profileId: "run-2026-09-15-a"
  calibratedAt: "2026-09-15T04:05:06Z"
  producer: "chessboard calibration"
  undistorted: false
  capture:
    resizeMode: "none"
    zoom: 1
    focusMode: "manual"
  quality:
    sampleCount: 24
    reprojectionErrorPx: 0.28
```

**標準の部分はROSのキーと形そのままである。** 歪みモデルは、`brown-conrady`の5係数（4係数は`k3 = 0`を足して書く）⇔`plumb_bob`、8係数⇔`rational_polynomial`、`kannala-brandt`⇔`equidistant`と対応する。ROSには「歪みなし」のモデルが無いので、歪みの無い画像は5つの0の`plumb_bob`で書き、読むと`none`に戻る。

**ROSに置き場の無い情報は`turbowarp_camera_source`の下に入れる。** 校正日時、どの校正か、適合判定に使う撮影条件は、プロファイルがまだ使えるかを決めるのに要る。項目名はプロファイルのもので、撮影条件は`MediaTrackSettings`の名前である。ROSの読み込み処理はキーを名前で引くだけでこの項目を見ないので、ファイルはROSでもそのまま読める。この項目の無い素のROSファイルは`missing-field`で拒否する。校正日時を捏造すれば「分からない」が記録に化けるからである。

**読み込みはJSONと同じくfail closedである。** ほかのトップレベルのキー、単位行列でない平行化行列（ステレオの組のもの）、ビニングや切り出した関心領域、固定値の違う内部行列、ROSが定めていない係数の数は、該当する項目を示して拒否する。値そのものはJSONと同じ検証器を通る。読めるYAMLはyaml-cppとPyYAMLが書くもの（ブロックとフローのコレクション、引用符、コメント）で、アンカー、エイリアス、タグ、ブロックスカラー、複数文書は推測せずに拒否する。

同じ規則を、TurboWarpの外のコード（校正アプリが書いたファイルを確かめるテストなど）のために関数として公開している。

```ts
import {
  readProfileText,
  readCameraProfileDocument,
  serializeCameraInfoYaml,
  evaluateProfileCompatibility,
  readCameraConditions
} from "@kubohiroya/turbowarp-camera-source/profile";
```

### ブラウザストレージ

プロファイルはブラウザ内に保持でき、次の作業や別ウィンドウでファイルを読み直さずに済む。`save camera profile for [CAMERA_ID] to browser storage`は登録済みプロファイルをIndexedDB（データベース`kubohiroya-camera-source`、object store`camera-profiles`、キーは`profileId`）へ書き込み、BroadcastChannel`kubohiroya-camera-source:camera-profiles`で保存を知らせる。`stored camera profiles generation`は、このウィンドウでも同じoriginの別ウィンドウでも保存のたびに増えるので、別ウィンドウの校正アプリを待つ作品はこの整数だけを見て、動いたら復元すればよい。

```text
restore stored camera profile for [pose]
if <(stored camera profile result for [pose]) = [restored]> then
  ... レンズ校正を省略 ...
```

**これはキャッシュであってバックアップではない。** ストレージは1つのブラウザプロファイルの1つのoriginに属し、ホストやポートが違えば見えず、ブラウザが消すこともある。**書き出したプロファイルファイルが正本**なので、そちらを残しておくこと。

**復元はfail closedである。** 候補は`calibratedAt`の新しい順に、ブロックで指定したcamera IDへ付け替えたうえで、そのカメラの現在の構成と照合する。登録するのは`compatible`なものだけ。`undetermined`（たとえばカメラがまだフレームを届けていない）は弱いyesではなく、該当がなければそのカメラに登録済みのプロファイルはそのまま残る。結果は`restored`／`none`／`incompatible`／`undetermined`／`unavailable`、保存は`saved`／`no-profile`／`unavailable`を返す。

`register camera profile [PROFILE_JSON] as [CAMERA_ID]`はファイルに対して同じ付け替えを行う。校正アプリで`default`として解いたプロファイルを、利用側の作品で`pose`として登録できる。

**同じ型番のカメラが2台あるとき。** 2台は同じラベルと同じ撮影条件を報告するので、互いの校正が`compatible`になる。`restore stored camera profile calibrated on the device of [CAMERA_ID]`は、記録されたdevice IDがそのカメラの今のデバイスと一致するプロファイルだけを候補にする。device IDはoriginとブラウザのプロファイルごとで、ストレージの範囲と同じである。ファイルから持ち込んだプロファイルには別のブラウザのdevice IDが入っているので、カメラに登録し、`bind camera profile for [CAMERA_ID] to its current device`（`compatible`なものだけを結び付ける）を実行してから保存する。1台のカメラのために校正アプリを開くアプリは、クエリパラメータ`cameraDeviceId`・`cameraWidth`・`cameraHeight`・`cameraFrameRate`でカメラと使うサイズを指定し、`start shared camera [CAMERA_ID] requested by this page`がそのとおりに開始する。

## 互換性

0.16.0では、ブラウザ自身のカメラボタンをステージに置く3つのブロックを追加した。
`start shared camera [CAMERA_ID] from the browser's camera button`、`hide the camera button for
shared camera [CAMERA_ID]`、`browser's camera button available?`である。エディタで開いた`.sb3`の
ように、ドキュメントがTurboWarpのもので、作品の上にcapability elementを置くhostが居ない場合の
ためのものである。streamは`getUserMedia`を呼ばずに`adoptCamera`を通って届き、すでにstreamを持つ
カメラIDは訊き直さずそのstreamに合流する。拒否、要素を持たないブラウザ、取得失敗はいずれも
`shared camera error code`に載るので、通常の`start shared camera`の経路は残る。既存のブロックと
capabilityのメンバーは変えていない。

0.15.0では`getInfo()`に`docsURI`と`blockIconURI`を宣言した。この拡張を同梱するホストが、
パレットのアイコンとドキュメントボタンを描けるようになる。既存のブロックとcapabilityのメンバーは
変えていない。

0.14.0では呼び出し側が持っているstreamを共有する`adoptCamera`と、`./runtime`に`CameraAdoptOptions`・
`CameraLeaseOptions`の宣言を追加した。`CameraAcquireOptions`のメンバーは変えていない。既存のブロックと
capabilityのメンバーは変えていない。

0.13.0ではframe sourceに`frameTime`を追加した。既存のブロックとcapabilityのメンバーは変えていない。

0.12.0ではデバイスで絞る復元、`bind camera profile ... to its current device`、`camera profile ... belongs to its current device?`、`start shared camera [CAMERA_ID] requested by this page`を追加した。既存のブロックとcapabilityのメンバーは変えていない。

0.11.0では校正ファイルをROSの`camera_info` YAMLで読み書きするようにした。`camera profile YAML`を追加し、`register camera profile`はYAMLも受け取り、処理だけを持つ関数を`./profile`で公開した。既存のブロックとcapabilityのメンバーは変えていない。

0.10.0では校正プロファイルのブラウザストレージと`register camera profile as`を追加した。既存のブロックとcapabilityのメンバーは変えていない。

未リリースの変更は破壊的である。`CameraFrameSource.mirrored`は`previewFlip`へ置き換えた。軸を名指しでき、かつ「描画の話であって画素の話ではない」と言えるためである。previewブロックの`MIRRORED`引数は`PREVIEW_FLIP`へ置き換え、booleanはもう読まない。`acquireCamera`は`previewFlip`を受け取り、`mirrored`は受け付けない。frame sourceのinterfaceを手書きで持っている利用側は、公開した`./runtime`のimportへ移ること。そうしていればこの変更はビルド時に分かった。

0.6.0ではcamera IDごとの開始失敗情報を公開し、inactive streamまたは終了したvideo trackを停止状態として
扱います。既存のcamera ID、lease ownership、preview動作は変更しません。

0.5.0ではGPU-backed previewの表示・非表示・mirror設定と、実際のframe width／height／rateを
TurboWarpブロックとして公開します。既定動作は変更しません。

0.4.0ではopt-inのGPU-backed video previewを追加します。Extension ID、ブロックopcode、camera lease
ownership、device selection、release semanticsは変更しません。`preview: true`を指定しないconsumerは、
従来のcamera-source動作を維持します。

## 開発

```bash
npm install --global corepack@latest
corepack enable
pnpm install --frozen-lockfile
pnpm run check
```

GitHub Pages用の静的サイトは`docs/`にあり、英語版は`docs/index.html`、日本語版は`docs/ja/index.html`です。

## ビルドの流れ

```text
TypeScript source
  -> Vite
  -> vite-plugin-turbowarp-extension
  -> dist/camera-source.js

Extension config + block definitions
  -> extension manifest plugin
  -> dist/extension-manifest.json
```

JavaScriptは、Extension Gallery向けのメタデータと標準の`(function (Scratch) { ... })(Scratch);`ラッパーを持つ、単一の非圧縮ファイルになります。

## プロジェクト構成

- `src/config.ts`：機能拡張のメタデータ。
- `src/block-definitions.json`：拡張本体とREADME生成で共有するブロックメタデータの正本。
- `src/extension.ts`：機能拡張の実装。
- `src/video-preview.ts`：GPUを使う`HTMLVideoElement`のプレビュー描画と資源管理。
- `src/index.ts`：拡張を登録するエントリーポイント。
- `src/globals.d.ts`：このプロジェクトで使うScratch APIの型宣言。
- manifestの生成器とJSON Schemaは[`@kubohiroya/turbowarp-extension-manifest`](https://github.com/kubohiroya/turbowarp-extension-manifest)が提供します。
- `scripts/generate-readme.ts`：日英READMEのブロック説明部分を更新します。
- `tests/`：単体テスト。
- `vite.config.ts`：TurboWarp向けのViteビルド設定。
- `dist/`：リポジトリに記録するTurboWarp用JavaScriptと拡張APIのmanifest。

## 拡張APIのmanifest

ビルドは`formatVersion: 1`の`dist/extension-manifest.json`を生成します。拡張ID、ブロックのopcodeと種類、引数のIDと型、メニュー参照を決定的な順序で記録します。`sb3-toolchain`などのツールは、同梱する拡張の更新やIDの移行に先立ってこの契約を比較できます。詳細は[設計文書（英語）](docs/architecture.md)と[v1のJSON Schema](https://github.com/kubohiroya/turbowarp-extension-manifest/blob/main/schemas/extension-manifest.schema.json)を参照してください。

実装やブロックメタデータを変更した場合は、記録対象の配布物を再生成して検証します。

```bash
pnpm run check:dist
```

## 生成ドキュメント

```bash
pnpm run docs
```

`pnpm run check`には`docs:check`も含まれます。`src/block-definitions.json`と日英READMEのブロック説明が一致しない場合は失敗します。

## ライセンス

SPDX-License-Identifier: MPL-2.0

固定入力の編集は拡張構築時の任意editor APIを使います。後からのAPI追加・差替えにはGUI再読込と拡張インスタンス再構築が必要です。Dialogs/FixedInputsは起動時既定OFFです。未変更rawは保持し、reporterは評価しません。機器・sessionの実行条件は実行時検証の責務です。固定fieldのSchema正本は`schemas/block-editor-fixed-inputs.schema.json`、`docs/schemas/`は`scripts/generate-fixed-input-docs.mjs`による生成物です。Schema URIは識別子で、編集時に取得しません。
