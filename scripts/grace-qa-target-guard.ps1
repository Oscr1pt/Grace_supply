function Assert-GraceQaTarget {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory = $true)][string]$SupabaseWorkdir,
    [Parameter(Mandatory = $true)][string]$ApiUrl,
    [Parameter(Mandatory = $true)][string]$DatabaseContainer,
    [Parameter(Mandatory = $true)][System.Collections.IDictionary]$Labels
  )

  $expectedProjectId = 'gracechg39docs20261121'
  $expectedApiUrl = 'http://127.0.0.1:62001'
  $expectedContainer = "supabase_db_$expectedProjectId"
  $resolvedWorkdir = Resolve-Path -LiteralPath $SupabaseWorkdir -ErrorAction Stop
  $configPath = Join-Path $resolvedWorkdir.Path 'supabase\config.toml'
  if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
    throw 'The selected workdir does not contain supabase/config.toml.'
  }

  $config = Get-Content -LiteralPath $configPath -Raw
  $projectMatches = [regex]::Matches($config, '(?m)^\s*project_id\s*=\s*"([^"]+)"\s*$')
  if ($projectMatches.Count -ne 1 -or $projectMatches[0].Groups[1].Value -ne $expectedProjectId) {
    throw 'Refusing: the selected Supabase workdir is not the dedicated Grace QA project.'
  }
  if ($ApiUrl -cne $expectedApiUrl) {
    throw 'Refusing: the Supabase API URL is not the dedicated loopback QA endpoint.'
  }
  if ($DatabaseContainer -cne $expectedContainer) {
    throw 'Refusing: the PostgreSQL container name is not the dedicated Grace QA container.'
  }
  if ($Labels['com.supabase.cli.project'] -cne $expectedProjectId -or
      $Labels['com.docker.compose.project'] -cne $expectedProjectId) {
    throw 'Refusing: Docker labels do not prove exclusive Grace QA project ownership.'
  }

  return [pscustomobject]@{
    Workdir = $resolvedWorkdir.Path
    ProjectId = $expectedProjectId
    ApiUrl = $expectedApiUrl
    DatabaseContainer = $expectedContainer
  }
}
