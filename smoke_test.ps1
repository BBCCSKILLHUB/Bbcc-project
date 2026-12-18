$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:5000'
$api = "$base/api"

function Call($method, $path, $body, $token) {
  $h = @{}
  if ($token) { $h.Authorization = "Bearer $token" }
  try {
    if ($null -ne $body) {
      $json = ($body | ConvertTo-Json -Depth 8)
      $r = Invoke-RestMethod -Method $method -Uri "$api$path" -Headers $h -ContentType 'application/json' -Body $json -TimeoutSec 20
    }
    else {
      $r = Invoke-RestMethod -Method $method -Uri "$api$path" -Headers $h -TimeoutSec 20
    }
    return @{ ok = $true; status = 200; data = $r }
  }
  catch {
    $resp = $_.Exception.Response
    $code = 0; $msg = ''
    if ($resp) {
      try { $code = [int]$resp.StatusCode } catch { }
      try { $sr = New-Object System.IO.StreamReader($resp.GetResponseStream()); $msg = $sr.ReadToEnd() } catch { }
    }
    if (-not $msg) { $msg = $_.Exception.Message }
    return @{ ok = $false; status = $code; data = $msg }
  }
}
function Check($name, $cond, $detail) {
  $st = 'FAIL'
  if ($cond) { $st = 'PASS' }
  Write-Output ("{0} :: {1} {2}" -f $st, $name, $detail)
}

$cfg = Call GET '/config' $null $null
Check 'config public' ($cfg.ok -and $null -ne $cfg.data.site) ''

if ($cfg.data.needSetup) { $adm = Call POST '/setup' @{ name = 'Test Admin'; username = 'admin'; password = 'admin12345' } $null }
else { $adm = Call POST '/login' @{ id = 'admin'; password = 'admin12345' } $null }
$admTok = $adm.data.token
Check 'admin setup/login' ($adm.ok -and $admTok -and $adm.data.user.role -eq 'admin') "$($adm.status)"

$r = Call POST '/register' @{ name = 'Evil'; phone = '9999999900'; password = 'evil1234'; email = 'sky140052@gmail.com'; fatherName = 'x'; course = 'c'; address = 'a' } $null
Check 'env admin email blocked on register' ((-not $r.ok) -and ($r.status -eq 400)) "$($r.status) $($r.data)"

$stu = Call POST '/register' @{ name = 'Test Student'; fatherName = 'Test Father'; phone = '9999999901'; password = 'stu12345'; email = 'stu1@test.com'; course = 'BSEB Class 10th (Matric)'; address = 'Test Address' } $null
Check 'register student' ($stu.ok -and $stu.data.token -and $stu.data.user.role -eq 'student' -and $stu.data.user.roll -like 'BBCC*') "$($stu.status) $($stu.data)"

$r = Call POST '/login' @{ id = 'stu1@test.com'; password = 'stu12345' } $null
Check 'student login by email' ($r.ok -and $r.data.user.role -eq 'student') "$($r.status)"
$stuTok = $r.data.token
$stuId = $r.data.user.id

$r = Call GET '/students' $null $stuTok
Check 'student cannot GET /students' ((-not $r.ok) -and $r.status -eq 403) "$($r.status)"

$r = Call POST '/students' @{ name = 'Blocked Kid'; phone = '9999999902'; password = 'kid12345'; email = 'kid1@test.com'; fatherName = 'f'; course = 'c'; address = 'a' } $admTok
$kidId = $r.data.student.id
Check 'admin create student' ($r.ok -and $kidId) "$($r.status)"
$r = Call PUT "/students/$kidId/admin-meta" @{ status = 'inactive' } $admTok
Check 'admin block student' ($r.ok -and $r.data.student.status -eq 'inactive') "$($r.status)"
$r = Call PUT "/students/$kidId" @{ name = 'Blocked Kid'; phone = '9999999902'; fatherName = 'f'; course = 'c'; address = 'a' } $admTok
Check 'edit keeps blocked status' ($r.ok -and $r.data.student.status -eq 'inactive') "$($r.status) $($r.data)"

$r = Call POST '/library' @{ title = 'Test Book'; subject = 'Maths'; description = 'd'; price = 50; link = 'https://example.com/x' } $admTok
$libId = $r.data.item.id
Check 'admin create library link' ($r.ok -and $libId) "$($r.status)"

$r = Call GET '/library' $null $stuTok
$it = $r.data.items | Where-Object { $_.id -eq $libId }
$hasUrl = $false
if ($it) { $hasUrl = ($it.PSObject.Properties.Name -contains 'url') }
Check 'student sees item locked without url' ($r.ok -and $it -and (-not $it.unlocked) -and (-not $hasUrl)) ''

$r = Call PUT "/students/$stuId/access" @{ unlockedLibrary = @($libId); unlockedSeries = @() } $admTok
Check 'admin grant access' ($r.ok -and ($r.data.student.unlockedLibrary -contains $libId)) "$($r.status)"
$r = Call GET '/library' $null $stuTok
$it = $r.data.items | Where-Object { $_.id -eq $libId }
Check 'student sees unlocked + url' ($r.ok -and $it.unlocked -and $it.url -eq 'https://example.com/x') "unlocked=$($it.unlocked)"

$r = Call POST '/series' @{ title = 'Test Series'; subject = 'Sci'; description = 'd'; price = 0 } $admTok
$serId = $r.data.series.id
Check 'admin create series' ($r.ok -and $serId) "$($r.status)"
$r = Call POST "/series/$serId/days" @{ dayNo = 1; title = 'Day One'; link = 'https://example.com/day1' } $admTok
Check 'admin add series day' ($r.ok -and $r.data.day.id) "$($r.status)"

$r = Call GET '/public/library' $null $null
$pubHit = $r.data.books | Where-Object { $_.id -eq $libId }
Check 'public library catalog' ($r.ok -and $pubHit) ''

$r = Call GET '/bharti/init?sessionKey=guestsk_test1' $null $null
Check 'bharti init guest -> no teachers list' ($r.ok -and @($r.data.teachers).Count -eq 0) "teachers=$(@($r.data.teachers).Count)"
$r = Call GET '/bharti/init?sessionKey=guestsk_test2' $null $stuTok
Check 'bharti init logged-in -> teachers present' ($r.ok -and @($r.data.teachers).Count -ge 1) "teachers=$(@($r.data.teachers).Count)"

$r = Call POST '/bharti/chat' @{ sessionKey = 'guestsk_test1'; message = 'hello' } $null
Check 'bharti chat guest reply' ($r.ok -and $r.data.replyMsg.text) "$($r.status)"

$r = Call POST '/live/start' @{ title = 'Test Live'; subject = 'Maths'; hostPeerId = 'lp_host_test1' } $admTok
Check 'admin start live' ($r.ok -and $r.data.live.id) "$($r.status)"
$r = Call GET '/live/status' $null $stuTok
$hasHost = $false
if ($r.data.live) { $hasHost = ($r.data.live.PSObject.Properties.Name -contains 'hostPeerId') }
Check 'student live status hides hostPeerId' ($r.ok -and $r.data.live -and (-not $hasHost)) ''
$r = Call GET '/live/status' $null $admTok
Check 'staff live status has hostPeerId' ($r.ok -and $r.data.live.hostPeerId -eq 'lp_host_test1') ''
$r = Call POST '/live/signal' @{ kind = 'join'; fromPeer = 'lp_stu_test1'; toPeer = 'lp_someone_else' } $stuTok
Check 'student live signal accepted (forced to host)' ($r.ok) "$($r.status)"
$r = Call POST '/live/stop' $null $admTok
Check 'admin stop live' ($r.ok) "$($r.status)"

$r = Call POST '/staff' @{ role = 'teacher'; name = 'Test Teacher'; email = 't1@test.com'; password = 'tea12345' } $admTok
$tchId = $r.data.staff.id
Check 'admin create teacher' ($r.ok -and $tchId) "$($r.status)"

try {
  $wr = Invoke-WebRequest -Uri "$base/data/portal_db.json" -TimeoutSec 10 -UseBasicParsing
  Check 'public data json blocked' $false "status $($wr.StatusCode)"
}
catch {
  $c = 0; try { $c = [int]$_.Exception.Response.StatusCode } catch { }
  Check 'public data json blocked' ($c -eq 404) "status $c"
}

try {
  $wr = Invoke-WebRequest -Uri "$base/" -TimeoutSec 10 -UseBasicParsing
  Check 'index page served' ($wr.StatusCode -eq 200 -and $wr.Content -match 'app.js') ''
}
catch { Check 'index page served' $false $_.Exception.Message }

$r = Call GET '/push/key' $null $null
Check 'push key endpoint' ($r.ok -and $r.data.publicKey) ''
$r = Call POST '/enquiry' @{ name = 'Enq Test'; phone = '9999999903'; studentClass = 'Class 10th'; message = 'hello' } $null
Check 'public enquiry' ($r.ok) "$($r.status)"

$r = Call GET '/settings' $null $admTok
Check 'admin get settings' ($r.ok -and $r.data.settings.founder.name) "$($r.status)"
$r = Call PUT '/settings' @{ bhartiCustomPrompt = 'test prompt line' } $admTok
Check 'admin save settings prompt' ($r.ok -and $r.data.site.bhartiCustomPrompt -eq 'test prompt line') "$($r.status)"

$r = Call GET '/admin/db-stats' $null $admTok
Check 'admin db-stats' ($r.ok -and @($r.data.databases).Count -ge 2) "$($r.status)"

$r = Call POST '/me/password' @{ oldPassword = 'stu12345'; newPassword = 'stu54321' } $stuTok
Check 'student change password' ($r.ok) "$($r.status)"
$r = Call POST '/login' @{ id = 'stu1@test.com'; password = 'stu54321' } $null
Check 'student login new password' ($r.ok) "$($r.status)"

foreach ($id in @($kidId, $stuId)) { Call DELETE "/students/$id" $null $admTok | Out-Null }
if ($tchId) { Call DELETE "/staff/$tchId" $null $admTok | Out-Null }
Call DELETE "/library/$libId" $null $admTok | Out-Null
Call DELETE "/series/$serId" $null $admTok | Out-Null
Write-Output 'DONE'
