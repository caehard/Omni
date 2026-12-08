# Cria o atalho "Omni" (com ícone) na área de trabalho, que abre abrir-omni.bat.
# Uso: powershell -ExecutionPolicy Bypass -File tools\criar-atalho.ps1 [-ComWindows]
#   -ComWindows  também liga o servidor quando o Windows inicia (para mestrar do celular a qualquer hora).
param([switch]$ComWindows)
$raiz = Split-Path -Parent $PSScriptRoot
$shell = New-Object -ComObject WScript.Shell

$atalho = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Omni.lnk'))
$atalho.TargetPath = Join-Path $raiz 'abrir-omni.bat'
$atalho.WorkingDirectory = $raiz
$atalho.IconLocation = (Join-Path $raiz 'vtt\icones\omni.ico') + ',0'
$atalho.WindowStyle = 7   # minimizado: só a janela do app aparece
$atalho.Description = 'Omni — mesa virtual'
$atalho.Save()
Write-Host "Atalho criado na area de trabalho: Omni"

if ($ComWindows) {
  $py = (Get-Command python -ErrorAction SilentlyContinue).Source
  if (-not $py) { $py = (Get-Command py -ErrorAction Stop).Source }
  $ini = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Omni servidor.lnk'))
  $ini.TargetPath = $py
  $ini.Arguments = '"' + (Join-Path $raiz 'servidor.py') + '"'
  $ini.WorkingDirectory = $raiz
  $ini.IconLocation = (Join-Path $raiz 'vtt\icones\omni.ico') + ',0'
  $ini.WindowStyle = 7
  $ini.Save()
  Write-Host "O servidor vai ligar junto com o Windows (para desfazer: apague 'Omni servidor' em shell:startup)"
}
