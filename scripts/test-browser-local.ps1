param(
  [string]$SupabaseWorkdir = $env:GRACE_QA_SUPABASE_WORKDIR
)

$ErrorActionPreference = 'Stop'
$expectedProjectId = 'gracechg39docs20261121'
. (Join-Path $PSScriptRoot 'grace-qa-target-guard.ps1')
if (-not $SupabaseWorkdir) {
  throw 'Pass -SupabaseWorkdir or set GRACE_QA_SUPABASE_WORKDIR to the dedicated Grace QA Supabase directory.'
}
$resolvedWorkdir = (Resolve-Path -LiteralPath $SupabaseWorkdir -ErrorAction Stop).Path
$configPath = Join-Path $resolvedWorkdir 'supabase\config.toml'
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
  throw 'Selected workdir does not contain supabase/config.toml.'
}
$config = Get-Content -LiteralPath $configPath -Raw
$projectMatches = [regex]::Matches($config, '(?m)^\s*project_id\s*=\s*"([^"]+)"\s*$')
if ($projectMatches.Count -ne 1 -or $projectMatches[0].Groups[1].Value -cne $expectedProjectId) {
  throw 'Refusing: browser tests only accept the dedicated Grace QA Supabase workdir.'
}

$previousErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$statusLines = @(& npx.cmd --offline --yes supabase@2.121.0 status --workdir $resolvedWorkdir -o env 2>$null)
$statusExitCode = $LASTEXITCODE
$ErrorActionPreference = $previousErrorActionPreference
if ($statusExitCode -ne 0) { throw 'Supabase CLI status failed for the verified Grace QA workdir.' }

$status = @{}
foreach ($line in $statusLines) {
  $text = [string]$line
  $separator = $text.IndexOf('=')
  if ($separator -gt 0) {
    $name = $text.Substring(0, $separator)
    $value = $text.Substring($separator + 1).Trim('"')
    if ($name -in @('API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'INBUCKET_URL', 'MAILPIT_URL')) {
      $status[$name] = $value
    }
  }
}
foreach ($name in @('API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY')) {
  if (-not $status[$name]) { throw "Supabase CLI did not return required local field $name." }
}

$dockerContext = 'desktop-linux'
$ErrorActionPreference = 'Continue'
$projectContainers = @(& docker --context $dockerContext ps -a --filter "label=com.supabase.cli.project=$expectedProjectId" --format '{{.Names}}' 2>$null)
$dockerExitCode = $LASTEXITCODE
$ErrorActionPreference = $previousErrorActionPreference
if ($dockerExitCode -ne 0) { throw 'Docker could not enumerate containers for the verified Grace QA project.' }
$databaseContainers = @($projectContainers | Where-Object { [string]$_ -like 'supabase_db_*' })
if ($databaseContainers.Count -ne 1) { throw 'Refusing: expected exactly one PostgreSQL container for Grace QA.' }
$databaseContainer = [string]$databaseContainers[0]
$labelJson = & docker --context $dockerContext inspect $databaseContainer --format '{{json .Config.Labels}}'
if ($LASTEXITCODE -ne 0) { throw 'Docker could not inspect the candidate PostgreSQL container.' }
$labelObject = $labelJson | ConvertFrom-Json
$labels = @{}
foreach ($property in $labelObject.PSObject.Properties) { $labels[$property.Name] = [string]$property.Value }
$target = Assert-GraceQaTarget -SupabaseWorkdir $resolvedWorkdir -ApiUrl $status.API_URL `
  -DatabaseContainer $databaseContainer -Labels $labels
$containerState = & docker --context $dockerContext inspect $target.DatabaseContainer `
  --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}'
if ($LASTEXITCODE -ne 0) { throw 'Could not verify the PostgreSQL container state.' }
$stateParts = ([string]$containerState) -split '\|', 2
if ($stateParts[0] -ne 'running' -or $stateParts[1] -ne 'healthy') {
  throw 'Refusing to run browser tests: the verified QA PostgreSQL container is not healthy.'
}
foreach ($path in @('/auth/v1/health', '/rest/v1/')) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri ($target.ApiUrl + $path) -TimeoutSec 8
    if ([int]$response.StatusCode -ne 200) { throw "Local service $path returned an unexpected status." }
  } catch { throw "Refusing to run: the verified local Supabase endpoint $path is unavailable." }
}

$env:VITE_SUPABASE_URL = $target.ApiUrl
$env:VITE_SUPABASE_ANON_KEY = $status.ANON_KEY
$env:LOCAL_SUPABASE_URL = $target.ApiUrl
$env:LOCAL_SUPABASE_ANON_KEY = $status.ANON_KEY
$env:LOCAL_SUPABASE_SERVICE_ROLE_KEY = $status.SERVICE_ROLE_KEY
$env:LOCAL_SUPABASE_CONTAINER = $target.DatabaseContainer
$env:DOCKER_CONTEXT = $dockerContext
if ($status.INBUCKET_URL) { $env:LOCAL_MAILPIT_URL = $status.INBUCKET_URL }
elseif ($status.MAILPIT_URL) { $env:LOCAL_MAILPIT_URL = $status.MAILPIT_URL }

Write-Output "Verified browser-test target $($target.ProjectId) at the local loopback endpoint."
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
  & npm.cmd run test:browser
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
