$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $MyInvocation.MyCommand.Path
$bat = Join-Path $project 'iniciar.bat'
$desktop = [Environment]::GetFolderPath('Desktop')
$linkPath = Join-Path $desktop 'Meu Controle Financeiro.lnk'
$wsh = New-Object -ComObject WScript.Shell
$link = $wsh.CreateShortcut($linkPath)
$link.TargetPath = $bat
$link.WorkingDirectory = $project
$link.Description = 'Abrir Meu Controle Financeiro'
$link.IconLocation = "$env:SystemRoot\System32\imageres.dll, 109"
$link.Save()
Write-Host "Atalho criado em: $linkPath" -ForegroundColor Green
