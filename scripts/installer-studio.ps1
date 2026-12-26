[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
try {
    $repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
    $python = Join-Path $repo 'worker\.venv\Scripts\python.exe'
    $pythonWindow = Join-Path $repo 'worker\.venv\Scripts\pythonw.exe'
    $icon = Join-Path $repo 'worker\src\eav\studio\static\studio.ico'
    if (!(Test-Path -LiteralPath $python) -or !(Test-Path -LiteralPath $pythonWindow)) {
        throw 'Le venv du worker manque. Prepare worker\.venv selon la documentation du projet.'
    }
    if (!(Get-Command ffmpeg -ErrorAction SilentlyContinue) -or
        !(Get-Command ffprobe -ErrorAction SilentlyContinue)) {
        throw 'FFmpeg ou FFprobe est introuvable dans le PATH.'
    }
    & $python -c 'import torch, tkinter; raise SystemExit(not torch.cuda.is_available())'
    if ($LASTEXITCODE -ne 0) { throw 'Torch CUDA ou le selecteur de fichiers Tk est indisponible dans le venv.' }
    if (!(Test-Path -LiteralPath $icon)) { throw "L'icone du Studio manque." }

    $shell = New-Object -ComObject WScript.Shell
    foreach ($directory in @($shell.SpecialFolders.Item('Desktop'), $shell.SpecialFolders.Item('Programs'))) {
        if (!$directory -or !(Test-Path -LiteralPath $directory -PathType Container)) {
            throw 'Windows ne trouve pas le Bureau ou le menu Demarrer.'
        }
        $shortcut = $shell.CreateShortcut((Join-Path $directory 'SUNU MATCH Studio.lnk'))
        $shortcut.TargetPath = $pythonWindow
        $shortcut.Arguments = '-m eav.studio.app'
        $shortcut.WorkingDirectory = $repo
        $shortcut.IconLocation = "$icon,0"
        $shortcut.Description = 'Analyser un match sur ce PC'
        $shortcut.Save()
    }
    $protoKey = 'HKCU:\Software\Classes\sunu-studio'
    New-Item -Path $protoKey -Force | Out-Null
    Set-Item -Path $protoKey -Value 'URL:SUNU MATCH Studio'
    New-ItemProperty -Path $protoKey -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
    New-Item -Path "$protoKey\DefaultIcon" -Force | Out-Null
    Set-Item -Path "$protoKey\DefaultIcon" -Value "`"$icon`",0"
    New-Item -Path "$protoKey\shell\open\command" -Force | Out-Null
    Set-Item -Path "$protoKey\shell\open\command" -Value "`"$pythonWindow`" -m eav.studio.app `"%1`""
    Write-Host 'SUNU MATCH Studio est disponible sur le Bureau, le menu Demarrer et via sunu-studio://.' -ForegroundColor Green
    exit 0
} catch {
    Write-Host ("Installation interrompue. " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
