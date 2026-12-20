# Deploys the backend with SAM, then uploads the website to S3 with the API URL filled in.
# Needs: AWS CLI + SAM CLI installed, and `aws configure` done. Region defaults to Mumbai.
param(
  [string]$Stack = "coldcall",
  [string]$Region = "ap-south-1"
)
# Native tools (sam, aws) write progress to stderr; with "Stop", Windows PowerShell 5.1 would abort on it.
# Each step checks $LASTEXITCODE instead.
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot

sam deploy --template-file template.yaml --stack-name $Stack --region $Region `
  --capabilities CAPABILITY_IAM --resolve-s3 --no-confirm-changeset --no-fail-on-empty-changeset
if ($LASTEXITCODE -ne 0) { throw "sam deploy failed" }

$json = aws cloudformation describe-stacks --stack-name $Stack --region $Region `
  --query "Stacks[0].Outputs" --output json
if ($LASTEXITCODE -ne 0) { throw "could not read stack outputs" }
$outputs = ($json -join "`n") | ConvertFrom-Json
$api    = ($outputs | Where-Object { $_.OutputKey -eq "ApiUrl" }).OutputValue
$bucket = ($outputs | Where-Object { $_.OutputKey -eq "WebBucketName" }).OutputValue
$site   = ($outputs | Where-Object { $_.OutputKey -eq "WebsiteUrl" }).OutputValue
if (-not $api -or -not $bucket -or -not $site) { throw "stack outputs missing (ApiUrl / WebBucketName / WebsiteUrl)" }

# Build a copy of web/ with the real API URL (web/config.js stays "" for the local server).
$dist = Join-Path $PSScriptRoot ".dist"
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
Copy-Item -Recurse (Join-Path $PSScriptRoot "web") $dist
[IO.File]::WriteAllText((Join-Path $dist "config.js"), "window.API_BASE = `"$api`";`n")

aws s3 sync $dist "s3://$bucket" --delete --region $Region
if ($LASTEXITCODE -ne 0) { throw "upload failed" }

Write-Host ""
Write-Host "API:     $api"
Write-Host "Website: $site"
