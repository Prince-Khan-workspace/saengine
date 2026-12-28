<#
.SYNOPSIS
    Starts a program from a tree that assemble.py made, without a setup.
.DESCRIPTION
        powershell -ExecutionPolicy Bypass -File scripts\split\run.ps1 -Tree <folder> [-Project <folder>]

    On the first start, and again when the tree was assembled anew, it prepares the tree with what
    this checkout already has: links to its installed npm packages, its own copy of Electron under
    the program's name and icon, the compiled built-in extensions on the program's list, and the
    transpiled interface. Everything it makes is in folders that git ignores.

    The program keeps its settings, windows and extensions in <Tree>-data, apart from every
    installed SAEngine program, and uses the Python of this checkout's .venv with the engine of the
    tree. It writes the process id.
.PARAMETER Tree
    The assembled tree.
.PARAMETER Project
    A project folder to open. Without it the program shows its start page or the last project.
.PARAMETER DataDir
    Where the program keeps its own data. Defaults to the tree's path with "-data" after it.
.PARAMETER Source
    The checkout with the installed packages and Electron. Defaults to the one this script is in.
.PARAMETER Python
    The Python to use. Defaults to .venv\Scripts\python.exe of the source checkout.
.PARAMETER Port
    A remote debugging port, for tests.
.PARAMETER PrepareOnly
    Prepare the tree, but start nothing.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Tree,
    [string]$Project = '',
    [string]$DataDir = '',
    [string]$Source = '',
    [string]$Python = '',
    [int]$Port = 0,
    [switch]$PrepareOnly
)
$ErrorActionPreference = 'Stop'

if (-not $Source) { $Source = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$Tree = (Resolve-Path -LiteralPath $Tree).Path.TrimEnd('\')
$Source = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$definitionFile = Join-Path $Tree 'program.json'
$workbench = Join-Path $Tree 'workbench'
if (-not (Test-Path -LiteralPath $definitionFile) -or -not (Test-Path -LiteralPath $workbench)) {
    throw "$Tree is not the tree of a program with screens (scripts\split\assemble.py makes one)."
}
if ($Tree -eq $Source) { throw 'The tree must not be the source checkout.' }
$definition = Get-Content -LiteralPath $definitionFile -Raw -Encoding UTF8 | ConvertFrom-Json
$product = Get-Content -LiteralPath (Join-Path $workbench 'product.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $DataDir) { $DataDir = "$Tree-data" }
if (-not $Python) { $Python = Join-Path $Source '.venv\Scripts\python.exe' }
if (-not (Test-Path -LiteralPath $Python)) { throw "There is no Python at $Python. Name one with -Python." }
if ($Project) { $Project = (Resolve-Path -LiteralPath $Project).Path }
$sourceWorkbench = Join-Path $Source 'workbench'
$build = Join-Path $workbench '.build'
$null = New-Item -ItemType Directory -Force -Path $build

function Invoke-Robocopy([string[]]$Arguments) {
    & robocopy @Arguments /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE): $($Arguments -join ' ')" }
}

# --- The installed npm packages: links, never copies --------------------------------------------
foreach ($name in @('node_modules', 'build\node_modules')) {
    $link = Join-Path $workbench $name
    $target = Join-Path $sourceWorkbench $name
    if (-not (Test-Path -LiteralPath $link)) {
        if (-not (Test-Path -LiteralPath $target)) { throw "$target is missing: run npm ci in $sourceWorkbench." }
        $null = New-Item -ItemType Junction -Path $link -Target $target
    }
}

# Electron's types, which only a type check needs.
$typings = Join-Path $sourceWorkbench '.build\typings'
if ((Test-Path -LiteralPath $typings) -and -not (Test-Path -LiteralPath (Join-Path $build 'typings'))) {
    Copy-Item -LiteralPath $typings -Destination $build -Recurse
}

# --- Electron under the program's own name and icon ----------------------------------------------
$electron = Join-Path $build 'electron'
$exe = Join-Path $electron "$($product.nameShort).exe"
$icon = Join-Path $workbench 'resources\win32\code.ico'
if (-not (Test-Path -LiteralPath $exe) -or
    (Get-Item -LiteralPath $icon).LastWriteTimeUtc -gt (Get-Item -LiteralPath $exe).LastWriteTimeUtc) {
    $from = Join-Path $sourceWorkbench '.build\electron'
    $sourceProduct = Get-Content -LiteralPath (Join-Path $sourceWorkbench 'product.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $sourceExe = "$($sourceProduct.nameShort).exe"
    if (-not (Test-Path -LiteralPath (Join-Path $from $sourceExe))) {
        throw "Electron is missing in $from. Start SAEngine from sources once (scripts\run-saengine.ps1)."
    }
    Write-Host "Copying Electron as $($product.nameShort).exe"
    Invoke-Robocopy @($from, $electron, '/E', '/XF', $sourceExe)
    Copy-Item -LiteralPath (Join-Path $from $sourceExe) -Destination $exe -Force
    $rcedit = Join-Path $workbench 'node_modules\rcedit\bin\rcedit.exe'
    & $rcedit $exe --set-icon $icon --set-version-string ProductName $product.nameLong `
        --set-version-string FileDescription $product.nameLong --set-version-string OriginalFilename "$($product.nameShort).exe"
    if ($LASTEXITCODE -ne 0) { throw "Could not set the icon of $exe (rcedit exit code $LASTEXITCODE)." }
    (Get-Item -LiteralPath $exe).LastWriteTimeUtc = [DateTime]::UtcNow
}

# --- What depends on the assembled files ---------------------------------------------------------
$commit = & git -C $Tree rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw "$Tree has no commit: assemble it again." }
$stamp = Join-Path $build 'saengine-run.txt'
$extensions = Join-Path $build 'program-extensions'
$ready = (Test-Path -LiteralPath $stamp) -and ((Get-Content -LiteralPath $stamp -Raw).Trim() -eq $commit) -and
    (Test-Path -LiteralPath (Join-Path $workbench 'out\main.js'))
if (-not $ready) {
    # The icon font, which the build takes from its package.
    Copy-Item -LiteralPath (Join-Path $workbench 'node_modules\@vscode\codicons\dist\codicon.ttf') `
        -Destination (Join-Path $workbench 'src\vs\base\browser\ui\codicons\codicon') -Force
    Write-Host 'Transpiling the interface'
    Push-Location $workbench
    try {
        & node build/next/index.ts transpile
        if ($LASTEXITCODE -ne 0) { throw "The interface could not be transpiled (exit code $LASTEXITCODE)." }
    } finally {
        Pop-Location
    }
    # Only the extensions the program keeps, as its setup has them. One without code comes from the
    # tree; one with code from the source checkout, where it is compiled.
    foreach ($name in $definition.extensions) {
        $folder = Join-Path $workbench "extensions\$name"
        $manifest = Get-Content -LiteralPath (Join-Path $folder 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($manifest.main -or $manifest.browser) { $folder = Join-Path $sourceWorkbench ".build\extensions\$name" }
        if (-not (Test-Path -LiteralPath $folder)) { throw "The compiled extension $name is missing: $folder." }
        Invoke-Robocopy @($folder, (Join-Path $extensions $name), '/MIR', '/XJ')
    }
    foreach ($old in Get-ChildItem -LiteralPath $extensions -Directory) {
        if ($definition.extensions -notcontains $old.Name) { Remove-Item -LiteralPath $old.FullName -Recurse -Force }
    }
    Set-Content -LiteralPath $stamp -Value $commit -Encoding ASCII
}

# --- The program's own data ------------------------------------------------------------------------
$userData = Join-Path $DataDir 'user-data'
$settings = Join-Path $userData 'User\settings.json'
if (-not (Test-Path -LiteralPath $settings)) {
    $null = New-Item -ItemType Directory -Force -Path (Split-Path $settings)
    $values = [ordered]@{
        'saengine.python.path' = ($Python -replace '\\', '/')
        'update.mode' = 'none'
        'telemetry.telemetryLevel' = 'off'
    } | ConvertTo-Json
    [IO.File]::WriteAllText($settings, $values, (New-Object Text.UTF8Encoding $false))
}
if ($PrepareOnly) { Write-Host "$($product.nameLong) is ready in $Tree"; return }

$arguments = @(
    "`"$workbench`"",
    "--user-data-dir=`"$userData`"",
    "--extensions-dir=`"$(Join-Path $DataDir 'extensions')`"",
    "--builtin-extensions-dir=`"$extensions`""
)
if ($Port) {
    $arguments += @(
        "--remote-debugging-port=$Port",
        '--disable-features=CalculateNativeWinOcclusion',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding'
    )
}
# A known switch between: the program reads the word after an unknown one as its value.
$arguments += '--new-window'
if ($Project) { $arguments += "`"$Project`"" }

$environment = @{
    PYTHONPATH = "$Tree\python\src;$Tree\third_party\opensees-studio\src"
    NODE_ENV = 'development'
    VSCODE_DEV = '1'
    VSCODE_CLI = '1'
    VSCODE_SKIP_PRELAUNCH = '1'
    ELECTRON_RUN_AS_NODE = $null
}
$before = @{}
foreach ($name in $environment.Keys) {
    $before[$name] = [Environment]::GetEnvironmentVariable($name)
    [Environment]::SetEnvironmentVariable($name, $environment[$name])
}
try {
    $process = Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $workbench -PassThru
} finally {
    foreach ($name in $before.Keys) { [Environment]::SetEnvironmentVariable($name, $before[$name]) }
}
Write-Host "Started $($product.nameLong) (PID $($process.Id)); its data is in $DataDir."
$process.Id
