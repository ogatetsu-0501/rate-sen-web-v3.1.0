$ErrorActionPreference = "Stop"

$root = (Get-Location).Path
$payload = Join-Path $PSScriptRoot "payload"
$packagePath = Join-Path $root "package.json"
$legalPath = Join-Path $root "apps/public-web/src/features/legal/LegalView.tsx"

if (-not (Test-Path $packagePath)) {
    throw "package.json が見つかりません。rate-sen-web のプロジェクトルートで実行してください。"
}
if (-not (Test-Path $legalPath)) {
    throw "LegalView.tsx が見つかりません。v5.6.2 のソースへ適用してください。"
}

$package = Get-Content $packagePath -Raw | ConvertFrom-Json
if ($package.version -notin @("5.6.2", "5.7.0")) {
    throw "想定外のバージョン $($package.version) です。v5.6.2 へ適用してください。"
}

Get-ChildItem $payload -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($payload.Length).TrimStart('\', '/')
    $destination = Join-Path $root $relative
    $destinationDirectory = Split-Path $destination -Parent
    New-Item -ItemType Directory -Force -Path $destinationDirectory | Out-Null
    Copy-Item $_.FullName $destination -Force
}

$legal = [IO.File]::ReadAllText($legalPath)

function Replace-Required([string]$source, [string]$old, [string]$new, [string]$label) {
    if ($source.Contains($new)) {
        return $source
    }
    if (-not $source.Contains($old)) {
        throw "プライバシーポリシー更新箇所 '$label' が見つかりません。LegalView.tsx を確認してください。"
    }
    return $source.Replace($old, $new)
}

$oldDate = @'
function PrivacyContent() {
  return (
    <>
      <p className="legal-date">制定日：2026年8月20日</p>
'@
$newDate = @'
function PrivacyContent() {
  return (
    <>
      <p className="legal-date">制定日：2026年8月20日 / 改定日：2026年10月8日</p>
'@
$legal = Replace-Required $legal $oldDate $newDate "改定日"

$oldInfo = '        <li>IPアドレス、ブラウザ・端末に関する情報等、本サイトの提供や不正利用防止に伴い技術的に処理される情報</li>'
$newInfo = @'
        <li>IPアドレス、ブラウザ・端末に関する情報等、本サイトの提供や不正利用防止に伴い技術的に処理される情報</li>
        <li>閲覧したページ、参照元、端末種別およびサイト内操作等の利用状況に関する情報</li>
'@.TrimEnd()
$legal = Replace-Required $legal $oldInfo $newInfo "取得情報"

$oldPurpose = '        <li>本サイトの改善</li>'
$newPurpose = @'
        <li>本サイトの改善</li>
        <li>本サイトの利用状況の把握および機能・表示内容の改善</li>
'@.TrimEnd()
$legal = Replace-Required $legal $oldPurpose $newPurpose "利用目的"

$oldExternal = @'
      <p>各サービスにおける情報の取扱いについては、Googleが定める規約およびプライバシーに関する方針が適用されます。</p>

      <h2>4. ブラウザ等への情報の保存</h2>
'@
$newExternal = @'
      <p>各サービスにおける情報の取扱いについては、Googleが定める規約およびプライバシーに関する方針が適用されます。</p>
      <p>本サイトでは、利用状況の把握および改善のためGoogle Analyticsを利用します。ページの閲覧、参照元、ブラウザ・端末に関する情報、および統計ページの「大会別・月別・累計」の切替操作等を集計します。</p>
      <p>Google Analyticsのイベントには、BEYRateのログインID、Firebase UID、プレイヤーID、登録ベイその他の大会個人データを送信しません。</p>
      <p>Google Analyticsは、広告機能および広告パーソナライズ用のシグナルを無効にした状態で利用します。</p>

      <h2>4. ブラウザ等への情報の保存</h2>
'@
$legal = Replace-Required $legal $oldExternal $newExternal "Google Analytics記載"

[IO.File]::WriteAllText($legalPath, $legal, [Text.UTF8Encoding]::new($false))

Write-Host "v5.7.0 アクセス解析パッチを適用しました。" -ForegroundColor Green
Write-Host "続けて以下を実行してください:"
Write-Host "  npm version 5.7.0 --no-git-tag-version"
Write-Host "  npm test"
Write-Host "  npm run build"
