param([int]$Port=4177,[switch]$NoOpen,[switch]$Portable)
$ErrorActionPreference='Stop'
if ($env:LAVKA_NO_OPEN -eq '1') { $NoOpen=$true }
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'bootstrap.ps1')
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$lock=$null
try {
    if ($Port -lt 1 -or $Port -gt 65535) { throw 'Порт должен быть от 1 до 65535.' }
    $installation=Get-InstallationId $root
    if (Get-LavkaServer $Port $installation) {
        Write-Host "Игра уже работает: http://127.0.0.1:$Port"
        if (-not $NoOpen) { Start-Process -FilePath "http://127.0.0.1:$Port" }
        exit 0
    }
    if (Test-PortBusy $Port) { throw 'Порт занят другой программой или старым запуском игры. Закройте прежнее окно игры и повторите Play.cmd.' }
    $local=Join-Path $root '.local'; [void][IO.Directory]::CreateDirectory($local)
    try { $lock=[IO.File]::Open((Join-Path $local 'launcher.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None) }
    catch {
        $cause=$_.Exception
        while ($cause.InnerException) { $cause=$cause.InnerException }
        if ($cause -is [UnauthorizedAccessException]) { throw 'Нет прав на папку игры. Распакуйте её в Документы или Загрузки.' }
        if ($cause -isnot [IO.IOException]) { throw }
        for ($i=0;$i -lt 40;$i++) {
            Start-Sleep -Milliseconds 500
            if (Get-LavkaServer $Port $installation) {
                if (-not $NoOpen) { Start-Process -FilePath "http://127.0.0.1:$Port" }
                exit 0
            }
        }
        throw 'Другой запуск ещё готовит игру. Подождите завершения подготовки в первом окне.'
    }
    Write-Host 'Лавка: проверяю файлы и среду запуска...'
    $arch=Get-NativeArchitecture
    $spec=Get-RuntimeSpec (Join-Path $PSScriptRoot 'runtime.json') $arch
    $node=Resolve-Node $spec (Join-Path $local 'runtime') -Portable:$Portable
    if ($NoOpen) { Write-Host 'Готово. Адрес игры появится ниже. Чтобы остановить игру, закройте это окно.' }
    else { Write-Host 'Готово. Сейчас откроется браузер. Чтобы остановить игру, закройте это окно.' }
    $env:PORT=[string]$Port
    $arguments=@((Join-Path $PSScriptRoot 'serve.mjs'))
    if ($NoOpen) { $arguments+='--no-open' }
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Сервер игры остановился с ошибкой. Проверьте сообщение выше.' }
} catch {
    Write-Host ('Не удалось запустить игру: '+$_.Exception.Message) -ForegroundColor Red
    Write-Host 'Проверьте интернет для первой загрузки Node.js и права на папку. Либо используйте готовый Windows-архив с Node.js внутри.'
    exit 1
} finally { if ($lock) { $lock.Dispose() } }
