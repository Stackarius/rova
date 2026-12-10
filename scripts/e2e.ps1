# OAU Seat end-to-end API verification (PowerShell).
#
# Exercises the demo-critical flows against a running API and database:
#   auth -> ticket purchase (mock payment) -> QR validation -> deployment lifecycle
#   -> admin/role enforcement.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/e2e.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/e2e.ps1 -BaseUrl http://127.0.0.1:8080
#
# Prerequisites: the API is running and the demo seed has been applied
# (`go run ./cmd/seed`). Exit code is non-zero if any check fails.

param(
  [string]$BaseUrl = "http://127.0.0.1:8080"
)

$ErrorActionPreference = "Stop"
$base = $BaseUrl.TrimEnd("/")
$script:pass = 0
$script:fail = 0

function Check($name, $cond, $detail) {
  if ($cond) {
    Write-Output ("PASS  " + $name + $(if ($detail) { "  " + $detail } else { "" }))
    $script:pass++
  } else {
    Write-Output ("FAIL  " + $name + $(if ($detail) { "  " + $detail } else { "" }))
    $script:fail++
  }
}

function Login($email, $pw) {
  $body = @{ email = $email; password = $pw } | ConvertTo-Json
  return Invoke-RestMethod "$base/api/v1/auth/login" -Method Post -ContentType 'application/json' -Body $body
}

function AuthH($token) { return @{ Authorization = "Bearer $token" } }

function TryReq($method, $url, $headers, $body) {
  try {
    $params = @{ Method = $method; Uri = $url; Headers = $headers; TimeoutSec = 15 }
    if ($null -ne $body) {
      $params.ContentType = 'application/json'
      $params.Body = ($body | ConvertTo-Json -Depth 8)
    }
    $r = Invoke-RestMethod @params
    return [pscustomobject]@{ ok = $true; status = 200; data = $r; body = "" }
  } catch {
    $resp = $_.Exception.Response
    $status = 0
    if ($resp) { try { $status = [int]$resp.StatusCode } catch { $status = 0 } }
    $msg = ""
    try {
      $sr = New-Object System.IO.StreamReader($resp.GetResponseStream())
      $msg = $sr.ReadToEnd()
      $sr.Close()
    } catch {}
    return [pscustomobject]@{ ok = $false; status = $status; data = $null; body = $msg }
  }
}

Write-Output "== Health =="
$health = Invoke-RestMethod "$base/health"
Check "api healthy" ($health.status -eq "ok" -and $health.database -eq "ok") ("payment=" + $health.payment)

Write-Output "== Auth =="
$student = Login 'student@oau-seat.demo' 'Student123!'
$operator = Login 'operator@oau-seat.demo' 'Operator123!'
$coord = Login 'coordinator@oau-seat.demo' 'Coordinator123!'
$admin = Login 'admin@oau-seat.demo' 'Admin123!'
Check "student login" ($student.user.role -eq 'STUDENT')
Check "operator login" ($operator.user.role -eq 'OPERATOR')
Check "coordinator login" ($coord.user.role -eq 'COORDINATOR')
Check "admin login" ($admin.user.role -eq 'ADMIN')
$sh = AuthH $student.token
$oh = AuthH $operator.token
$ch = AuthH $coord.token
$ah = AuthH $admin.token

Write-Output "== Ticketing + mock payment =="
$prices = Invoke-RestMethod "$base/api/v1/ticket-prices" -Headers $sh
$price = $prices.ticketPrices | Where-Object { $_.active } | Select-Object -First 1
Check "ticket price available" ($null -ne $price) ("price=" + $price.name)
$init = Invoke-RestMethod "$base/api/v1/payments/initialize" -Method Post -Headers $sh -ContentType 'application/json' -Body (@{ ticketPriceId = $price.id } | ConvertTo-Json)
$ref = $init.payment.reference
Check "payment initialized" ($init.payment.status -eq 'PENDING') ("ref=" + $ref)
Check "checkout url present" ($init.checkoutUrl -like "*/app/checkout/*") $init.checkoutUrl
$c1 = Invoke-RestMethod "$base/api/v1/payments/$ref/mock-confirm" -Method Post -Headers $sh -ContentType 'application/json' -Body '{}'
$ticket = $c1.ticket
Check "ticket issued ACTIVE" ($ticket.status -eq 'ACTIVE') ("code=" + $ticket.ticketCode)
$c2 = Invoke-RestMethod "$base/api/v1/payments/$ref/mock-confirm" -Method Post -Headers $sh -ContentType 'application/json' -Body '{}'
Check "mock-confirm idempotent" ($c2.ticket.id -eq $ticket.id)

Write-Output "== Operator validation =="
$veh = Invoke-RestMethod "$base/api/v1/vehicles" -Headers $oh
$vehicle = $veh.vehicles | Where-Object { $_.status -ne 'OUT_OF_SERVICE' } | Select-Object -First 1
$st = Invoke-RestMethod "$base/api/v1/stations" -Headers $oh
$station = $st.stations | Select-Object -First 1
$vbody = @{ qrToken = $ticket.qrToken; vehicleId = $vehicle.id; stationId = $station.id }
$b1 = TryReq 'Post' "$base/api/v1/validations/boarding" $oh $vbody
Check "boarding accepted" ($b1.ok -and $b1.data.result.ticketStatus -eq 'IN_USE') ("bus=" + $vehicle.registrationNumber)
$b2 = TryReq 'Post' "$base/api/v1/validations/boarding" $oh $vbody
Check "duplicate boarding rejected" ((-not $b2.ok) -and $b2.status -eq 409) ("http=" + $b2.status)
$d1 = TryReq 'Post' "$base/api/v1/validations/dropoff" $oh $vbody
Check "dropoff accepted" ($d1.ok -and $d1.data.result.ticketStatus -eq 'REDEEMED')
$d2 = TryReq 'Post' "$base/api/v1/validations/dropoff" $oh $vbody
Check "duplicate dropoff rejected" ((-not $d2.ok) -and $d2.status -eq 409) ("http=" + $d2.status)

Write-Output "== Deployment lifecycle =="
$rec = Invoke-RestMethod "$base/api/v1/allocations/recommendations" -Headers $ch
Check "recommendations endpoint" ($null -ne $rec.recommendations) ("count=" + @($rec.recommendations).Count)
$veh2 = Invoke-RestMethod "$base/api/v1/vehicles" -Headers $ch
$depVehicle = $veh2.vehicles | Where-Object { $_.status -ne 'OUT_OF_SERVICE' -and -not $_.activeDeploymentId } | Select-Object -First 1
$dest = $st.stations | Where-Object { $_.active -and $_.id -ne $depVehicle.currentStationId } | Select-Object -First 1
$created = TryReq 'Post' "$base/api/v1/deployments" $ch @{ vehicleId = $depVehicle.id; toStationId = $dest.id; reason = 'E2E verification transfer' }
Check "deployment created PROPOSED" ($created.ok -and $created.data.deployment.status -eq 'PROPOSED')
$depId = $created.data.deployment.id
$cycle = @()
foreach ($act in @('approve', 'dispatch', 'serve', 'return', 'complete')) {
  $r = TryReq 'Post' "$base/api/v1/deployments/$depId/$act" $ch @{}
  $cycle += [pscustomobject]@{ act = $act; ok = $r.ok; status = $(if ($r.ok) { $r.data.deployment.status } else { "HTTP " + $r.status }) }
}
$cycle | ForEach-Object { Write-Output ("   " + $_.act + " -> " + $_.status) }
Check "deployment completed" ($cycle[-1].status -eq 'COMPLETED')
$after = Invoke-RestMethod "$base/api/v1/deployments/$depId" -Headers $ch
Check "deployment events recorded" (@($after.events).Count -ge 5) ("events=" + @($after.events).Count)

Write-Output "== Admin + role enforcement =="
$stats = Invoke-RestMethod "$base/api/v1/admin/stats" -Headers $ah
Check "admin stats" ($null -ne $stats.stats)
$forbidden = TryReq 'Get' "$base/api/v1/admin/users" $sh $null
Check "student blocked from admin" ((-not $forbidden.ok) -and $forbidden.status -eq 403) ("http=" + $forbidden.status)
$lookup = TryReq 'Get' ("$base/api/v1/validations/lookup?code=" + $ticket.ticketCode) $oh $null
Check "operator lookup works" ($lookup.ok -and $lookup.data.ticket.ticketCode -eq $ticket.ticketCode)

Write-Output ("== RESULT: " + $script:pass + " passed, " + $script:fail + " failed ==")
if ($script:fail -gt 0) { exit 1 }
