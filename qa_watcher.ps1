# Vigilante de 0 Tokens para QA Reports de SAPIUS DESKTOP
$ErrorActionPreference = 'SilentlyContinue'

while ($true) {
    try {
        # Consultar solo los reportes pendientes de la plataforma DESKTOP
        $json = ssh -o BatchMode=yes -o ConnectTimeout=10 sapius-vps "/usr/local/bin/ea-php83 /home/wwsapi/sapius2/artisan qa:reports list --status=pending --platform=desktop"
        if ($json -and $json.Trim() -ne '[]' -and $json -match '"id"') {
            Write-Output "NUEVO_REPORTE_QA_DESKTOP_DETECTADO:"
            Write-Output $json
            exit 0
        }
    } catch {}

    Start-Sleep -Seconds 15
}
