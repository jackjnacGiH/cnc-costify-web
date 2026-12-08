param(
    [int]$Port = 5001,
    [string]$TestDirectory = (Join-Path $PSScriptRoot '..\Test File')
)

$ErrorActionPreference = 'Stop'
$files = Get-ChildItem -LiteralPath $TestDirectory -File |
    Where-Object { $_.Extension -match '^\.(stp|step)$' } |
    Sort-Object Name
$rows = @()
$failed = 0

foreach ($file in $files) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $raw = curl.exe -s -F "file=@$($file.FullName)" "http://127.0.0.1:$Port/api/step/stock"
    $watch.Stop()
    try {
        $json = $raw | ConvertFrom-Json
        if ($json.code -eq 'ASSEMBLY_NOT_SUPPORTED') {
            $outcome = 'REJECT_ASSEMBLY'
            $stock = '-'
        } else {
            $safe = $json.containment.ok -eq $true
            $outcome = if ($safe) { 'PASS' } else { 'FAIL' }
            if ($json.type -eq 'cylinder') {
                $stock = "D$($json.stock.diameter_mm)x$($json.stock.length_mm)"
            } else {
                $stock = "$($json.stock.height_mm)x$($json.stock.width_mm)x$($json.stock.depth_mm)"
            }
            if (-not $safe) { $failed++ }
        }
    } catch {
        $outcome = 'INVALID_JSON'
        $stock = '-'
        $failed++
    }
    $rows += [pscustomobject]@{
        File = $file.Name
        Sec = [math]::Round($watch.Elapsed.TotalSeconds, 3)
        Result = $outcome
        Type = $json.type
        Stock = $stock
    }
}

$rows | Format-Table -AutoSize
$seconds = [math]::Round(($rows | Measure-Object Sec -Sum).Sum, 3)
Write-Output "SUMMARY total=$($rows.Count) failed=$failed seconds=$seconds"
if ($failed -gt 0) { exit 1 }
