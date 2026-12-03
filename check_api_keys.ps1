<#
.SYNOPSIS
    API Key Quota, Consumption & Health Monitor (PowerShell version)
    System: Automated Resume Analysis (Mariwasa Siam Ceramics)

.DESCRIPTION
    Monitors Gemini AI rotation pool keys, live Google AI Studio token-count probes,
    and auxiliary services (IPROG SMS, Supabase Storage, Google OAuth) configured in .env.

.EXAMPLE
    .\check_api_keys.ps1
    .\check_api_keys.ps1 -Quota 1500 -Watch -WatchInterval 5
    .\check_api_keys.ps1 -GeminiOnly -NoLive -EnvFile backend\.env
#>

[CmdletBinding()]
param(
    [Alias('q')]
    [int]$Quota = $(if ($env:DAILY_QUOTA) { [int]$env:DAILY_QUOTA } else { 1500 }),

    [switch]$NoLive,

    [switch]$GeminiOnly,

    [Alias('w')]
    [switch]$Watch,

    [int]$WatchInterval = 5,

    [Alias('e')]
    [string]$EnvFile = ".env",

    [Alias('h')]
    [switch]$Help
)

$ErrorActionPreference = "Stop"

if ($Help) {
    Write-Host "API Key Consumption & Quota Monitor"
    Write-Host "Usage: .\check_api_keys.ps1 [OPTIONS]"
    Write-Host ""
    Write-Host "Options:"
    Write-Host "  -Quota, -q <NUM>         Set daily request quota baseline per key (default: 1500)"
    Write-Host "  -Watch, -w               Auto-refresh monitor every WatchInterval seconds"
    Write-Host "  -WatchInterval <SEC>     Refresh interval in seconds when -Watch is set (default: 5)"
    Write-Host "  -GeminiOnly              Display only Gemini API keys"
    Write-Host "  -NoLive                  Skip live endpoint probe calls"
    Write-Host "  -EnvFile, -e <PATH>      Path to .env file (default: .env)"
    Write-Host "  -Help, -h                Show this help message"
    exit 0
}

# Ensure TLS 1.2+ on Windows PowerShell 5.1
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
    # ignore on newer runtimes
}

# Locate .env file
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$ResolvedEnv = $EnvFile
if (-not (Test-Path -LiteralPath $ResolvedEnv)) {
    $Candidate1 = Join-Path $ScriptDir $EnvFile
    $Candidate2 = Join-Path $ScriptDir "backend\.env"
    if (Test-Path -LiteralPath $Candidate1) {
        $ResolvedEnv = $Candidate1
    } elseif (Test-Path -LiteralPath $Candidate2) {
        $ResolvedEnv = $Candidate2
    } else {
        Write-Host "Error: .env file not found at $EnvFile or backend\.env" -ForegroundColor Red
        exit 1
    }
}

$ESC = [char]27
$BOLD = "$ESC[1m"
$DIM = "$ESC[2m"
$GREEN = "$ESC[38;5;48m"
$YELLOW = "$ESC[38;5;220m"
$RED = "$ESC[38;5;196m"
$CYAN = "$ESC[38;5;51m"
$MAGENTA = "$ESC[38;5;207m"
$GRAY = "$ESC[38;5;244m"
$RESET = "$ESC[0m"

function Invoke-HttpProbe {
    param(
        [string]$Method = "GET",
        [string]$Url,
        [hashtable]$Headers = @{},
        [string]$Body = $null,
        [int]$TimeoutSec = 4
    )
    $result = [PSCustomObject]@{
        StatusCode = $null
        BodyText   = ""
        ErrorMsg   = ""
    }
    try {
        $reqParams = @{
            Uri             = $Url
            Method          = $Method
            TimeoutSec      = $TimeoutSec
            UseBasicParsing = $true
        }
        if ($Headers.Count -gt 0) {
            $reqParams["Headers"] = $Headers
        }
        if ($null -ne $Body -and $Body -ne "") {
            $reqParams["Body"] = $Body
            $reqParams["ContentType"] = "application/json"
        }
        $resp = Invoke-WebRequest @reqParams
        $result.StatusCode = [int]$resp.StatusCode
        $result.BodyText = [string]$resp.Content
    } catch [System.Net.WebException] {
        $webResp = $_.Exception.Response
        if ($null -ne $webResp) {
            $result.StatusCode = [int]$webResp.StatusCode
            try {
                $reader = New-Object System.IO.StreamReader($webResp.GetResponseStream())
                $result.BodyText = $reader.ReadToEnd()
                $reader.Close()
            } catch {
                $result.BodyText = ""
            }
        } else {
            $result.ErrorMsg = "TIMEOUT/NET_ERR"
        }
    } catch {
        # PowerShell 7+ HttpResponseException exposes .Response.StatusCode
        if ($_.Exception.PSObject.Properties['Response'] -and $null -ne $_.Exception.Response) {
            $result.StatusCode = [int]$_.Exception.Response.StatusCode
            if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                $result.BodyText = $_.ErrorDetails.Message
            }
        } else {
            $result.ErrorMsg = "TIMEOUT/NET_ERR"
        }
    }
    return $result
}

function Invoke-Monitor {
    $checkLive = -not $NoLive
    $showOther = -not $GeminiOnly

    try { Clear-Host } catch { }
    Write-Host "${BOLD}${CYAN}========================================================================================${RESET}"
    Write-Host "${BOLD}${CYAN}                     API KEY CONSUMPTION & HEALTH MONITOR                               ${RESET}"
    Write-Host "${BOLD}${CYAN}========================================================================================${RESET}"
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    Write-Host "${DIM}Timestamp: $ts  |  Source: $ResolvedEnv  |  Daily Baseline: $Quota reqs/key${RESET}"
    Write-Host ""

    # 0. Parse .env
    $envVars = @{}
    foreach ($rawLine in Get-Content -LiteralPath $ResolvedEnv -Encoding UTF8) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith("#")) { continue }
        $eqIdx = $line.IndexOf("=")
        if ($eqIdx -gt 0) {
            $k = $line.Substring(0, $eqIdx).Trim()
            $v = $line.Substring($eqIdx + 1).Trim().Trim('"').Trim("'")
            $envVars[$k] = $v
        }
    }

    # 1. Parse Gemini Keys
    $orderedKeys = New-Object System.Collections.Generic.List[string]
    $seen = New-Object System.Collections.Generic.HashSet[string]

    if ($envVars.ContainsKey("GEMINI_API_KEYS") -and $envVars["GEMINI_API_KEYS"]) {
        foreach ($part in ($envVars["GEMINI_API_KEYS"] -split '[,;\r\n]+')) {
            $trimmed = $part.Trim()
            if ($trimmed -and $seen.Add($trimmed)) {
                $orderedKeys.Add($trimmed)
            }
        }
    }

    foreach ($entry in $envVars.GetEnumerator()) {
        if ($entry.Key -match '^GEMINI_API_KEY(_\d+)?$' -and $entry.Value) {
            $val = $entry.Value.Trim()
            if ($val -and $seen.Add($val)) {
                $orderedKeys.Add($val)
            }
        }
    }

    $totalKeys = $orderedKeys.Count

    # 2. Try to fetch live backend stats from Docker container
    $backendStats = $null
    try {
        $pyCmd = "from app.utils.gemini_client import get_gemini_client; import json; print(json.dumps(get_gemini_client().get_status()))"
        $dockerOut = & docker exec resume_analysis_backend python -c $pyCmd 2>$null
        if ($LASTEXITCODE -eq 0 -and $dockerOut) {
            $backendStats = ($dockerOut -join "`n").Trim() | ConvertFrom-Json
        }
    } catch {
        $backendStats = $null
    }

    $keysSummaryMap = @{}
    if ($null -ne $backendStats -and $backendStats.PSObject.Properties['keys'] -and $null -ne $backendStats.keys) {
        for ($i = 0; $i -lt $backendStats.keys.Count; $i++) {
            $keysSummaryMap[$i] = $backendStats.keys[$i]
        }
    }

    $poolHealth = if ($null -ne $backendStats -and $backendStats.health) { ([string]$backendStats.health).ToUpper() } else { "READY" }
    $healthColor = if ($poolHealth -in @("HEALTHY", "READY")) {
        $GREEN
    } elseif ($poolHealth -match "FAILOVER|COOLDOWN") {
        $YELLOW
    } else {
        $RED
    }

    Write-Host "${BOLD}1. GEMINI AI ROTATION POOL${RESET}"
    Write-Host ("   Pool Size:           {0} keys configured" -f $totalKeys)
    Write-Host "   Pool Status:         ${healthColor}${poolHealth}${RESET}"
    if ($null -ne $backendStats -and $backendStats.active_key_label) {
        Write-Host ("   Active Primary Key:  {0}" -f $backendStats.active_key_label)
    }
    Write-Host ""

    Write-Host ("${BOLD} {0,-2}  {1,-17} {2,-12}  {3,-16}  {4,-18} {5,-9} {6}${RESET}" -f "#", "KEY (MASKED)", "STATUS", "CONSUMPTION BAR", "USAGE (USED/LIMIT)", "USAGE %", "RATE LIMITS")
    Write-Host "${GRAY}$('-' * 92)${RESET}"

    $totalRequestsAll = 0
    $totalLimitAll = $totalKeys * $Quota
    $exhaustedCount = 0
    $invalidCount = 0
    $activeCount = 0

    for ($idx = 0; $idx -lt $totalKeys; $idx++) {
        $key = $orderedKeys[$idx]
        $masked = if ($key.Length -gt 14) { $key.Substring(0, 7) + "..." + $key.Substring($key.Length - 5) } else { $key }

        $kStat = $keysSummaryMap[$idx]
        $appRequests = if ($null -ne $kStat -and $null -ne $kStat.total_requests) { [int]$kStat.total_requests } else { 0 }
        $rateLimits = if ($null -ne $kStat -and $null -ne $kStat.rate_limit_count) { [int]$kStat.rate_limit_count } else { 0 }
        $cooldownRem = if ($null -ne $kStat -and $null -ne $kStat.cooldown_remaining_seconds) { [double]$kStat.cooldown_remaining_seconds } else { 0.0 }
        $appStatus = if ($null -ne $kStat -and $kStat.status) { ([string]$kStat.status).ToLower() } else { "available" }

        $totalRequestsAll += $appRequests

        $liveStatusCode = $null
        $liveErrMsg = ""
        if ($checkLive) {
            $probeUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:countTokens?key=$key"
            $probeBody = '{"contents":[{"parts":[{"text":"ping"}]}]}'
            $probe = Invoke-HttpProbe -Method "POST" -Url $probeUrl -Body $probeBody -TimeoutSec 4
            $liveStatusCode = $probe.StatusCode
            if ($null -eq $liveStatusCode) {
                $liveErrMsg = $probe.ErrorMsg
            } elseif ($liveStatusCode -ne 200) {
                try {
                    $errJson = $probe.BodyText | ConvertFrom-Json
                    if ($errJson.error.status) {
                        $liveErrMsg = [string]$errJson.error.status
                    } elseif ($errJson.error.message) {
                        $msg = [string]$errJson.error.message
                        $liveErrMsg = $msg.Substring(0, [Math]::Min(25, $msg.Length))
                    }
                } catch {
                    $txt = [string]$probe.BodyText
                    $liveErrMsg = $txt.Substring(0, [Math]::Min(25, $txt.Length))
                }
            }
        }

        if ($liveStatusCode -eq 429 -or $appStatus -eq "cooldown" -or $cooldownRem -gt 0) {
            $rawStatus = "EXHAUSTED"
            $statusColor = $RED
            $pct = 100.0
            $usedDisplay = "$Quota / $Quota reqs"
            $exhaustedCount++
        } elseif ($liveStatusCode -in @(400, 403)) {
            $rawStatus = "INVALID"
            $statusColor = $MAGENTA
            $pct = 100.0
            $usedDisplay = "Rejected ($liveStatusCode)"
            $invalidCount++
        } elseif ($liveStatusCode -eq 200 -or $appStatus -eq "available") {
            $rawStatus = "ACTIVE"
            $statusColor = $GREEN
            $pct = if ($Quota -gt 0) { ($appRequests / $Quota) * 100.0 } else { 0.0 }
            $pct = [Math]::Min(100.0, [Math]::Max(0.0, $pct))
            $usedDisplay = "$appRequests / $Quota reqs"
            $activeCount++
        } else {
            $rawStatus = if ($liveErrMsg) { $liveErrMsg } else { "UNKNOWN" }
            $statusColor = $YELLOW
            $pct = if ($Quota -gt 0) { ($appRequests / $Quota) * 100.0 } else { 0.0 }
            $pct = [Math]::Min(100.0, [Math]::Max(0.0, $pct))
            $usedDisplay = "$appRequests / $Quota reqs"
        }

        $statusFormatted = ("{0}● {1,-10}{2}" -f $statusColor, $rawStatus, $RESET)

        $barWidth = 16
        $filled = [int][Math]::Round(($pct / 100.0) * $barWidth)
        $empty = $barWidth - $filled
        $barColor = if ($pct -ge 90.0) { $RED } elseif ($pct -ge 70.0) { $YELLOW } else { $GREEN }
        $barStr = $barColor + ([string]::new([char]0x2588, $filled)) + $GRAY + ([string]::new([char]0x2591, $empty)) + $RESET
        $pctFormatted = ("{0}{1,5:0.0}%{2}" -f $barColor, $pct, $RESET)

        $extraInfo = "$rateLimits hits"
        if ($cooldownRem -gt 0) {
            $extraInfo += (" ({0:0}s cd)" -f $cooldownRem)
        }

        Write-Host (" {0,-2}  {1,-17} {2}  {3}  {4,-18} {5}    {6}" -f ($idx + 1), $masked, $statusFormatted, $barStr, $usedDisplay, $pctFormatted, $extraInfo)
    }

    Write-Host "${GRAY}$('-' * 92)${RESET}"

    # Total Pool Aggregation
    $totalPct = if ($totalLimitAll -gt 0) { ($totalRequestsAll / $totalLimitAll) * 100.0 } else { 0.0 }
    $totalFilled = [int][Math]::Round(($totalPct / 100.0) * 24)
    $totalEmpty = 24 - $totalFilled
    $totalBarColor = if ($totalPct -ge 90.0) { $RED } elseif ($totalPct -ge 70.0) { $YELLOW } else { $GREEN }
    $totalBarStr = $totalBarColor + ([string]::new([char]0x2588, $totalFilled)) + $GRAY + ([string]::new([char]0x2591, $totalEmpty)) + $RESET

    Write-Host "${BOLD}TOTAL POOL CONSUMPTION:${RESET}"
    Write-Host ("  Progress:     {0}  {1}{2,5:0.00}%{3} ({4:N0} / {5:N0} total pool requests)" -f $totalBarStr, $totalBarColor, $totalPct, $RESET, $totalRequestsAll, $totalLimitAll)
    Write-Host "  Key Summary:  ${GREEN}${activeCount} Active${RESET}  |  ${RED}${exhaustedCount} Exhausted/Cooldown${RESET}  |  ${MAGENTA}${invalidCount} Invalid${RESET}"

    if ($null -ne $backendStats -and $backendStats.PSObject.Properties['totals'] -and $null -ne $backendStats.totals) {
        $totals = $backendStats.totals
        $succ = if ($null -ne $totals.successes) { [int]$totals.successes } else { 0 }
        $fail = if ($null -ne $totals.failures) { [int]$totals.failures } else { 0 }
        $rot = if ($null -ne $totals.rotations) { [int]$totals.rotations } else { 0 }
        Write-Host ("  App Totals:   {0:N0} successes, {1:N0} failures, {2:N0} key rotations" -f $succ, $fail, $rot)
    }

    # 3. Auxiliary API Services Section
    if ($showOther) {
        Write-Host ""
        Write-Host "${BOLD}2. OTHER CONFIGURED API SERVICES${RESET}"
        Write-Host "${GRAY}$('-' * 92)${RESET}"

        $smsToken = $envVars["IPROG_SMS_API_TOKEN"]
        if ($smsToken) {
            $maskedSms = if ($smsToken.Length -gt 10) { $smsToken.Substring(0, 6) + "..." + $smsToken.Substring($smsToken.Length - 4) } else { $smsToken }
            $smsStatus = "${YELLOW}NOT TESTED${RESET}"
            $smsBalance = "N/A"
            if ($checkLive) {
                $smsUrl = "https://www.iprogsms.com/api/v1/account/sms_credits?api_token=$([Uri]::EscapeDataString($smsToken))"
                $sResp = Invoke-HttpProbe -Method "GET" -Url $smsUrl -TimeoutSec 4
                if ($sResp.StatusCode -eq 200) {
                    try {
                        $sData = $sResp.BodyText | ConvertFrom-Json
                        $smsBalance = if ($null -ne $sData.data.load_balance) { [string]$sData.data.load_balance } else { "0.0" }
                    } catch {
                        $smsBalance = "0.0"
                    }
                    $smsStatus = "${GREEN}● ACTIVE${RESET}"
                } elseif ($null -ne $sResp.StatusCode) {
                    $smsStatus = "${RED}● ERROR ($($sResp.StatusCode))${RESET}"
                } else {
                    $smsStatus = "${YELLOW}TIMEOUT${RESET}"
                }
            }
            Write-Host ("  • {0}IPROG SMS API:{1}        {2,-16} Status: {3}   Balance: {0}{4} credits{1}" -f $BOLD, $RESET, $maskedSms, $smsStatus, $smsBalance)
        }

        $sbUrl = $envVars["SUPABASE_URL"]
        $sbAnon = $envVars["SUPABASE_ANON_KEY"]
        if ($sbUrl -and $sbAnon) {
            $maskedSb = if ($sbAnon.Length -gt 13) { $sbAnon.Substring(0, 8) + "..." + $sbAnon.Substring($sbAnon.Length - 5) } else { $sbAnon }
            $sbStatus = "${YELLOW}CONFIGURED${RESET}"
            if ($checkLive) {
                $sbResp = Invoke-HttpProbe -Method "GET" -Url ($sbUrl.TrimEnd('/') + "/storage/v1/bucket") -Headers @{
                    "apikey"        = $sbAnon
                    "Authorization" = "Bearer $sbAnon"
                } -TimeoutSec 4
                if ($sbResp.StatusCode -eq 200) {
                    $sbStatus = "${GREEN}● CONNECTED${RESET}"
                } elseif ($null -ne $sbResp.StatusCode) {
                    $sbStatus = "${YELLOW}HTTP $($sbResp.StatusCode)${RESET}"
                } else {
                    $sbStatus = "${YELLOW}TIMEOUT${RESET}"
                }
            }
            Write-Host ("  • {0}Supabase Storage:{1}     {2,-16} Status: {3}   Host: {4}" -f $BOLD, $RESET, $maskedSb, $sbStatus, $sbUrl)
        }

        $gClientId = $envVars["GOOGLE_CLIENT_ID"]
        if ($gClientId) {
            $maskedGid = if ($gClientId.Length -gt 22) { $gClientId.Substring(0, 12) + "..." + $gClientId.Substring($gClientId.Length - 10) } else { $gClientId }
            Write-Host ("  • {0}Google OAuth Client:{1}  {2,-16} Status: {3}● CONFIGURED{1}" -f $BOLD, $RESET, $maskedGid, $GREEN)
        }
    }

    Write-Host ""
    Write-Host "${DIM}Note: Gemini Free Tier quota resets daily at 00:00 Pacific Time (16:00 Manila Time).${RESET}"
}

if ($Watch) {
    try {
        while ($true) {
            Invoke-Monitor
            Write-Host ""
            Write-Host "${DIM}Auto-refreshing every $WatchInterval`s. Press Ctrl+C to exit.${RESET}"
            Start-Sleep -Seconds $WatchInterval
        }
    } finally {
        Write-Host ""
        Write-Host "${BOLD}Exiting monitor...${RESET}"
    }
} else {
    Invoke-Monitor
}
