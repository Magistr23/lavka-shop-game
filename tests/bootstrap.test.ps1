$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../scripts/bootstrap.ps1')
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$cache=Join-Path $root ('.local/test-bootstrap-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($cache)
function Assert($Condition,$Message) { if (-not $Condition) { throw $Message } }
function Fails([scriptblock]$Action,[string]$Pattern) {
    $failed=$false
    try { & $Action | Out-Null } catch { $failed=$true; Assert ($_.Exception.Message -match $Pattern) ('Unexpected error: '+$_.Exception.Message) }
    Assert $failed 'Expected rejection'
}
try {
    $spec=Get-RuntimeSpec (Join-Path $root 'scripts/runtime.json') 'x64'
    Assert ($spec.Version -eq '24.24.0') 'Wrong pinned version'
    Assert ($spec.ExeHash.Length -eq 64) 'Missing executable hash'
    Assert ((Get-RuntimeSpec (Join-Path $root 'scripts/runtime.json') 'arm64').Folder -match 'arm64$') 'ARM spec'
    Fails { Get-RuntimeSpec (Join-Path $root 'scripts/runtime.json') 'x86' } 'Windows'
    Fails { Assert-CacheChild (Join-Path $cache '..\outside') $cache } 'путь'
    Assert ((Get-InstallationId $root) -match '^[a-f0-9]{64}$') 'Installation identity'
    Write-Output 'PASS: pinned x64/ARM spec, unsupported platform, path boundary, installation identity'

    function Receive-NodeArchive($Url,$Destination) { [IO.File]::WriteAllBytes($Destination,[byte[]](1,2,3)) }
    Fails { Install-PortableNode $spec $cache } 'сумма архива'
    Assert (-not (Test-Path -LiteralPath (Join-Path $cache $spec.Folder))) 'Bad archive installed'
    Assert (@(Get-ChildItem -LiteralPath $cache -Force).Count -eq 0) 'Partial staging remained'
    Write-Output 'PASS: bad hash rejected, cache unchanged, staging removed'

    function Receive-NodeArchive($Url,$Destination) { [IO.File]::WriteAllBytes($Destination,[byte[]](1)); throw 'test network interrupted' }
    Fails { Install-PortableNode $spec $cache } 'network interrupted'
    Assert (@(Get-ChildItem -LiteralPath $cache -Force).Count -eq 0) 'Failed network left staging'
    Write-Output 'PASS: interrupted download does not install or leave partial runtime'

    $folder=Join-Path $cache $spec.Folder;[void][IO.Directory]::CreateDirectory($folder)
    [IO.File]::WriteAllBytes((Join-Path $folder 'node.exe'),[byte[]](1,2,3))
    $script:checks=0
    function Get-NodeVersion($Executable) { $script:checks++; throw 'must not execute corrupt binary' }
    function Install-PortableNode($Spec,$CacheRoot) { return 'verified-replacement' }
    Assert ((Resolve-Node $spec $cache -Portable) -eq 'verified-replacement') 'Corrupt cache not replaced'
    Assert ($script:checks -eq 0) 'Corrupt binary executed before hash check'
    Write-Output 'PASS: tampered cached executable is never run'

    $validSpec=$spec.Clone();$validSpec.ExeHash=(Get-FileHash -LiteralPath (Join-Path $folder 'node.exe') -Algorithm SHA256).Hash
    function Get-NodeVersion($Executable) { return [version]'24.24.0' }
    function Install-PortableNode($Spec,$CacheRoot) { throw 'download must not happen with valid cache' }
    Assert ((Resolve-Node $validSpec $cache -Portable) -eq (Join-Path $folder 'node.exe')) 'Valid cache not reused offline'
    Write-Output 'PASS: valid cached runtime bypasses all download/install actions (stand-in version check)'

    function Install-PortableNode($Spec,$CacheRoot) { return 'new-runtime' }
    function Get-NodeVersion($Executable) { return [version]'18.0.0' }
    Assert ((Resolve-Node $spec (Join-Path $cache 'other')) -eq 'new-runtime') 'Old installed runtime accepted'
    function Get-NodeVersion($Executable) { return [version]'24.24.0' }
    Assert ((Resolve-Node $spec (Join-Path $cache 'other')) -match 'node.exe$') 'Suitable installed runtime not reused'
    Write-Output 'PASS: installed runtime version check rejects old and accepts suitable Node (stand-in version check)'
} finally {
    [void](Assert-CacheChild $cache (Join-Path $root '.local'))
    Remove-Item -LiteralPath $cache -Recurse -Force
}
