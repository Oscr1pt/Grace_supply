param(
  [string]$SupabaseWorkdir = $env:GRACE_QA_SUPABASE_WORKDIR
)

$ErrorActionPreference = 'Stop'
$expectedProjectId = 'gracechg39docs20261121'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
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
  throw 'Refusing: this script only accepts the dedicated Grace QA Supabase workdir.'
}

# The CLI invocation is pinned and explicitly scoped. Capture status variables in memory only;
# none of the API keys are written to logs or echoed to the terminal.
$previousErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$statusLines = @(& npx.cmd --offline --yes supabase@2.121.0 status --workdir $resolvedWorkdir -o env 2>$null)
$statusExitCode = $LASTEXITCODE
$ErrorActionPreference = $previousErrorActionPreference
if ($statusExitCode -ne 0) {
  throw "Supabase CLI status failed for the verified Grace QA workdir (exit $statusExitCode)."
}

$status = @{}
foreach ($line in $statusLines) {
  $text = [string]$line
  $separator = $text.IndexOf('=')
  if ($separator -gt 0) {
    $name = $text.Substring(0, $separator)
    $value = $text.Substring($separator + 1).Trim('"')
    if ($name -in @('API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY')) { $status[$name] = $value }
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
if ($databaseContainers.Count -ne 1) {
  throw 'Refusing: the Grace QA project must resolve to exactly one PostgreSQL container.'
}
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
if ($LASTEXITCODE -ne 0) { throw 'Could not verify PostgreSQL container state.' }
$stateParts = ([string]$containerState) -split '\|', 2
if ($stateParts[0] -ne 'running' -or $stateParts[1] -ne 'healthy') {
  throw 'Refusing to run financial integration tests: the verified QA PostgreSQL container is not healthy.'
}

foreach ($path in @('/auth/v1/health', '/rest/v1/')) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri ($target.ApiUrl + $path) -TimeoutSec 8
    if ([int]$response.StatusCode -ne 200) { throw "Local service $path returned HTTP $([int]$response.StatusCode)." }
  } catch {
    throw "Refusing to run: the verified local Supabase endpoint $path is unavailable."
  }
}

Write-Output "Verified dedicated Grace QA project $($target.ProjectId), loopback API, Docker labels and healthy PostgreSQL."
$env:LOCAL_SUPABASE_URL = $target.ApiUrl
$env:LOCAL_SUPABASE_ANON_KEY = $status.ANON_KEY
$env:LOCAL_SUPABASE_SERVICE_ROLE_KEY = $status.SERVICE_ROLE_KEY
$env:LOCAL_SUPABASE_CONTAINER = $target.DatabaseContainer
$env:RUN_LOCAL_BUSINESS_INTEGRATION = '1'
$env:DOCKER_CONTEXT = $dockerContext
$env:CI = '1'

Push-Location $repoRoot
try {
  & node --test tests/business.integration.test.mjs
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
