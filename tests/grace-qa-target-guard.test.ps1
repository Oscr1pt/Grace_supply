$ErrorActionPreference = 'Stop'
$guardPath = Join-Path $PSScriptRoot '..\scripts\grace-qa-target-guard.ps1'
. $guardPath

$prefix = 'grace-qa-target-guard-test-'
$tempRoot = [System.IO.Path]::GetFullPath($env:TEMP)
$testDirectory = Join-Path $tempRoot ($prefix + [guid]::NewGuid().ToString('N'))
$supabaseDirectory = Join-Path $testDirectory 'supabase'
New-Item -ItemType Directory -Path $supabaseDirectory -Force | Out-Null
Set-Content -LiteralPath (Join-Path $supabaseDirectory 'config.toml') -Value 'project_id = "gracechg39docs20261121"' -Encoding utf8

$project = 'gracechg39docs20261121'
$labels = @{
  'com.supabase.cli.project' = $project
  'com.docker.compose.project' = $project
}
$valid = @{
  SupabaseWorkdir = $testDirectory
  ApiUrl = 'http://127.0.0.1:62001'
  DatabaseContainer = "supabase_db_$project"
  Labels = $labels
}

try {
  Assert-GraceQaTarget @valid | Out-Null

  foreach ($case in @(
    @{ Name = 'container belongs to another project'; Changes = @{ DatabaseContainer = 'supabase_db_other-project' } },
    @{ Name = 'Docker labels belong to another project'; Changes = @{ Labels = @{ 'com.supabase.cli.project' = 'other-project'; 'com.docker.compose.project' = 'other-project' } } },
    @{ Name = 'API is not the isolated loopback endpoint'; Changes = @{ ApiUrl = 'https://example.invalid' } }
  )) {
    $candidate = $valid.Clone()
    foreach ($key in $case.Changes.Keys) { $candidate[$key] = $case.Changes[$key] }
    $rejected = $false
    try { Assert-GraceQaTarget @candidate | Out-Null } catch { $rejected = $true }
    if (-not $rejected) { throw "Safety guard accepted simulated invalid target: $($case.Name)" }
  }

  Set-Content -LiteralPath (Join-Path $supabaseDirectory 'config.toml') -Value 'project_id = "other-project"' -Encoding utf8
  $rejectedWrongProject = $false
  try { Assert-GraceQaTarget @valid | Out-Null } catch { $rejectedWrongProject = $true }
  if (-not $rejectedWrongProject) { throw 'Safety guard accepted a workdir for another project.' }

  foreach ($scriptName in @('test-business-local.ps1', 'test-browser-local.ps1')) {
    $scriptPath = Join-Path $PSScriptRoot "..\scripts\$scriptName"
    $scriptSource = Get-Content -LiteralPath $scriptPath -Raw
    if ($scriptSource -match 'supabase_db_jewel-sales-hub|npx\.cmd\s+supabase[^\r\n]*\sstatus\s+-o') {
      throw "$scriptName contains an unscoped or foreign-project target."
    }
    if ($scriptSource -notmatch 'status\s+--workdir\s+\$resolvedWorkdir') {
      throw "$scriptName does not pass its explicit Supabase workdir to the CLI."
    }
    $tokens = $null
    $parseErrors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors) | Out-Null
    if ($parseErrors.Count) { throw "$scriptName has PowerShell parse errors." }
  }

  Write-Output 'Grace QA target guard tests PASS: invalid simulated targets rejected; both QA scripts use explicit workdirs and no foreign fixed container.'
} finally {
  $resolvedTemp = [System.IO.Path]::GetFullPath($testDirectory)
  if (-not $resolvedTemp.StartsWith($tempRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase) -or
      -not (Split-Path $resolvedTemp -Leaf).StartsWith($prefix, [System.StringComparison]::Ordinal)) {
    throw 'Refusing to remove an unexpected test temp directory.'
  }
  Remove-Item -LiteralPath $resolvedTemp -Recurse -Force
}
