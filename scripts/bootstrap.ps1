Set-StrictMode -Version Latest

function Get-RuntimeSpec {
    param([string]$ManifestPath, [string]$Architecture)
    $manifest = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $property = $manifest.platforms.PSObject.Properties[$Architecture]
    if ($null -eq $property) { throw 'Для этого компьютера нужен Node.js 20+ или Windows x64/ARM64.' }
    $spec = $property.Value
    if ($spec.url -notmatch '^https://nodejs\.org/dist/v[0-9.]+/node-v[0-9.]+-win-(x64|arm64)\.zip$' -or
        $spec.folder -notmatch '^node-v[0-9.]+-win-(x64|arm64)$' -or
        $spec.zipSha256 -notmatch '^[a-f0-9]{64}$' -or $spec.exeSha256 -notmatch '^[a-f0-9]{64}$') {
        throw 'Повреждён манифест переносимого Node.js.'
    }
    return @{ Folder=$spec.folder; Url=$spec.url; ZipHash=$spec.zipSha256; ExeHash=$spec.exeSha256; Version=$manifest.version }
}

function Get-NativeArchitecture {
    $arch = $env:PROCESSOR_ARCHITEW6432
    if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
    switch ($arch) { 'AMD64' { return 'x64' }; 'ARM64' { return 'arm64' }; default { return 'unsupported' } }
}

function Get-NodeVersion {
    param([string]$Executable)
    if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return $null }
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo.FileName=$Executable; $process.StartInfo.Arguments='--version'
    $process.StartInfo.UseShellExecute=$false; $process.StartInfo.CreateNoWindow=$true
    $process.StartInfo.RedirectStandardOutput=$true; $process.StartInfo.RedirectStandardError=$true
    try {
        [void]$process.Start()
        if (-not $process.WaitForExit(5000)) { $process.Kill(); return $null }
        $text=$process.StandardOutput.ReadToEnd().Trim()
        if ($process.ExitCode -eq 0 -and $text -match '^v(\d+)\.(\d+)\.(\d+)$') { return [version]$text.Substring(1) }
    } catch { return $null } finally { $process.Dispose() }
    return $null
}

function Assert-CacheChild {
    param([string]$Path,[string]$Root)
    $resolved=[IO.Path]::GetFullPath($Path)
    $prefix=[IO.Path]::GetFullPath($Root).TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar
    if (-not $resolved.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'Небезопасный путь кэша: операция отменена.' }
    return $resolved
}

function Receive-NodeArchive {
    param([string]$Url,[string]$Destination)
    [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $request=[Net.HttpWebRequest]::Create($Url)
    $request.Timeout=15000; $request.ReadWriteTimeout=15000; $request.AllowAutoRedirect=$false
    $response=$null; $input=$null; $output=$null
    try {
        $response=$request.GetResponse()
        if ([int]$response.StatusCode -ne 200 -or $response.ContentLength -gt 67108864) { throw 'Сервер вернул недопустимый архив.' }
        $input=$response.GetResponseStream(); $output=[IO.File]::Create($Destination)
        $buffer=New-Object byte[] 65536; $total=0L; $timer=[Diagnostics.Stopwatch]::StartNew()
        while (($read=$input.Read($buffer,0,$buffer.Length)) -gt 0) {
            $total+=$read
            if ($total -gt 67108864 -or $timer.Elapsed.TotalSeconds -gt 120) { throw 'Превышен размер или время загрузки Node.js.' }
            $output.Write($buffer,0,$read)
        }
        if ($total -eq 0 -or ($response.ContentLength -ge 0 -and $total -ne $response.ContentLength)) { throw 'Архив загрузился не полностью.' }
    } finally {
        if ($output) { $output.Dispose() }; if ($input) { $input.Dispose() }; if ($response) { $response.Dispose() }
    }
}

function Install-PortableNode {
    param([hashtable]$Spec,[string]$CacheRoot)
    [void][IO.Directory]::CreateDirectory($CacheRoot)
    $stage=Assert-CacheChild (Join-Path $CacheRoot ('.install-'+[guid]::NewGuid().ToString('N'))) $CacheRoot
    $final=Assert-CacheChild (Join-Path $CacheRoot $Spec.Folder) $CacheRoot
    [void][IO.Directory]::CreateDirectory($stage)
    try {
        Write-Host 'Загружаю проверенный переносимый Node.js с nodejs.org...'
        $zip=Join-Path $stage 'runtime.zip'; Receive-NodeArchive $Spec.Url $zip
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $Spec.ZipHash) { throw 'Контрольная сумма архива Node.js не совпала. Ничего не установлено.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive=[IO.Compression.ZipFile]::OpenRead($zip)
        $prepared=Join-Path $stage 'ready'; [void][IO.Directory]::CreateDirectory($prepared)
        try {
            foreach ($name in @('node.exe','LICENSE')) {
                $entry=$archive.GetEntry($Spec.Folder+'/'+$name)
                if (-not $entry -or $entry.Length -gt 157286400) { throw 'В архиве отсутствуют ожидаемые файлы Node.js.' }
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $prepared $name),$false)
            }
        } finally { $archive.Dispose() }
        $exe=Join-Path $prepared 'node.exe'
        if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $Spec.ExeHash) { throw 'Контрольная сумма node.exe не совпала.' }
        $version=Get-NodeVersion $exe
        if (-not $version -or $version.ToString() -ne $Spec.Version) { throw 'Переносимый Node.js не запускается на этом компьютере.' }
        if (Test-Path -LiteralPath $final) {
            $quarantine=Assert-CacheChild (Join-Path $CacheRoot ('.rejected-'+[guid]::NewGuid().ToString('N'))) $CacheRoot
            [void](Assert-CacheChild $final $CacheRoot)
            Move-Item -LiteralPath $final -Destination $quarantine
        }
        [void](Assert-CacheChild $prepared $CacheRoot)
        Move-Item -LiteralPath $prepared -Destination $final
        return (Join-Path $final 'node.exe')
    } finally {
        [void](Assert-CacheChild $stage $CacheRoot)
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    }
}

function Resolve-Node {
    param([hashtable]$Spec,[string]$CacheRoot,[switch]$Portable)
    $cached=Join-Path (Join-Path $CacheRoot $Spec.Folder) 'node.exe'
    if (Test-Path -LiteralPath $cached -PathType Leaf) {
        if ((Get-FileHash -LiteralPath $cached -Algorithm SHA256).Hash -eq $Spec.ExeHash) {
            $version=Get-NodeVersion $cached
            if ($version -and $version.ToString() -eq $Spec.Version) { return $cached }
        }
        Write-Host 'Переносимый Node.js повреждён; подготовлю новую проверенную копию.'
    }
    if (-not $Portable) {
        $installed=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($installed) {
            $version=Get-NodeVersion $installed.Source
            if ($version -and $version.Major -ge 20) { return $installed.Source }
        }
    }
    return (Install-PortableNode $Spec $CacheRoot)
}

function Get-InstallationId {
    param([string]$Root)
    $canonical=[IO.Path]::GetFullPath((Join-Path $Root 'dist')).TrimEnd('\','/').Replace('\','/').ToLowerInvariant()
    $sha=[Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($canonical)))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Get-LavkaServer {
    param([int]$Port,[string]$Installation)
    $response=$null
    try {
        $request=[Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/__lavka_health")
        $request.Timeout=1500; $request.ReadWriteTimeout=1500; $request.AllowAutoRedirect=$false; $request.Proxy=$null
        $response=$request.GetResponse()
        if ($response.ContentLength -gt 2048) { return $false }
        $input=$response.GetResponseStream()
        try {
            $buffer=New-Object byte[] 2049; $count=0
            while ($count -lt $buffer.Length) { $read=$input.Read($buffer,$count,$buffer.Length-$count); if ($read -eq 0) { break }; $count+=$read }
            if ($count -gt 2048) { return $false }
            $text=[Text.Encoding]::UTF8.GetString($buffer,0,$count)
        } finally { $input.Dispose() }
        $data=$text | ConvertFrom-Json
        return ($data.app -eq 'lavka-shop-game' -and $data.installation -eq $Installation)
    } catch { return $false } finally { if ($response) { $response.Dispose() } }
}

function Test-PortBusy {
    param([int]$Port)
    $client=New-Object Net.Sockets.TcpClient
    try { $task=$client.ConnectAsync('127.0.0.1',$Port); [void]$task.Wait(500); return $client.Connected }
    catch { return $false } finally { $client.Dispose() }
}
