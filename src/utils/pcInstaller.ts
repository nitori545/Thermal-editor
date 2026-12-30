import JSZip from 'jszip';
import { triggerDownload } from './is2';

function buildSelfContainedSnapshotHtml(): string {
  const cloned = document.documentElement.cloneNode(true) as HTMLElement;
  const rootEl = cloned.querySelector('#root');
  if (rootEl) {
    rootEl.innerHTML = '';
  }
  return `<!doctype html>\n${cloned.outerHTML}`;
}

export async function getStandaloneHtmlContent(): Promise<string> {
  if (window.location.protocol !== 'file:') {
    try {
      const resp = await fetch('/Fluke_Thermal_Studio.html', { cache: 'no-cache' });
      if (resp.ok) {
        let text = await resp.text();
        // Strip any hosting-proxy preview script that may be injected into served HTML responses
        text = text.replace(
          /<script\b[^>]*\bsrc=["']\/_aistudio-iframe\.js[^"']*["'][^>]*>\s*<\/script>/gi,
          ''
        );
        const hasRoot = text.includes('<div id="root">');
        const hasStandaloneMeta = /<meta\b[^>]*name=["']fluke-standalone["']/i.test(text);
        const hasDevEntryScript = /<script\b[^>]*\bsrc=["']\/src\/main\.tsx["']/i.test(text);
        if (hasRoot && (hasStandaloneMeta || !hasDevEntryScript)) {
          return text;
        }
      }
    } catch {
      // fall through to error/fallback
    }
  } else {
    return buildSelfContainedSnapshotHtml();
  }

  throw new Error(
    'Standalone HTML bundle is not built yet. Run "npm run build:html" or reload after build.'
  );
}

export async function downloadStandaloneHtml(): Promise<void> {
  const html = await getStandaloneHtmlContent();
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, 'Fluke_Thermal_Studio.html');
}

async function fetchIconBytes(): Promise<{ png192: Uint8Array | null; svgText: string | null }> {
  if (window.location.protocol === 'file:') {
    return { png192: null, svgText: null };
  }
  let png192: Uint8Array | null = null;
  let svgText: string | null = null;
  try {
    const rPng = await fetch('/pwa-192x192.png');
    if (rPng.ok) {
      png192 = new Uint8Array(await rPng.arrayBuffer());
    }
  } catch {
    // ignore
  }
  try {
    const rSvg = await fetch('/icon.svg');
    if (rSvg.ok) {
      svgText = await rSvg.text();
    }
  } catch {
    // ignore
  }
  return { png192, svgText };
}

/**
 * Wraps a PNG payload in a valid Windows .ICO container (Vista+ PNG-in-ICO format).
 */
function wrapPngAsIco(pngBytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(22 + pngBytes.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, 1, true); // count = 1 image
  out[6] = 192; // width
  out[7] = 192; // height
  out[8] = 0; // palette count
  out[9] = 0; // reserved
  view.setUint16(10, 1, true); // planes
  view.setUint16(12, 32, true); // bpp
  view.setUint32(14, pngBytes.length, true); // size of image data
  view.setUint32(18, 22, true); // offset of image data
  out.set(pngBytes, 22);
  return out;
}

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

function buildWindowsInstallBat(hasIco: boolean): string {
  const iconLine = hasIco
    ? `$Shortcut.IconLocation = "$InstallDir\\fluke_thermal.ico,0"`
    : `$Shortcut.IconLocation = "$BrowserExe,0"`;

  return toCrlf(`@echo off
setlocal EnableExtensions
title Fluke Thermal Studio - Windows PC Installer

set "SCRIPT_DIR=%~dp0"
set "INSTALL_DIR=%LOCALAPPDATA%\\FlukeThermalStudio"
set "TARGET_HTML=%INSTALL_DIR%\\Fluke_Thermal_Studio.html"

if not exist "%SCRIPT_DIR%Fluke_Thermal_Studio.html" (
  echo [ERROR] Could not find Fluke_Thermal_Studio.html next to this installer.
  echo Please extract the full ZIP archive before running Install_Windows_PC.bat.
  pause
  exit /b 1
)

echo Installing Fluke Thermal Studio to:
echo   %INSTALL_DIR%
echo.

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /Y "%SCRIPT_DIR%Fluke_Thermal_Studio.html" "%TARGET_HTML%" >nul
if exist "%SCRIPT_DIR%Uninstall_Windows_PC.bat" (
  copy /Y "%SCRIPT_DIR%Uninstall_Windows_PC.bat" "%INSTALL_DIR%\\Uninstall_Windows_PC.bat" >nul
)
if exist "%SCRIPT_DIR%fluke_thermal.ico" (
  copy /Y "%SCRIPT_DIR%fluke_thermal.ico" "%INSTALL_DIR%\\fluke_thermal.ico" >nul
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$InstallDir = '%INSTALL_DIR%';" ^
  "$HtmlPath = '%TARGET_HTML%';" ^
  "$HtmlUri = ([System.Uri]$HtmlPath).AbsoluteUri;" ^
  "$Edge1 = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\\Edge\\Application\\msedge.exe';" ^
  "$Edge2 = Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe';" ^
  "$Chrome1 = Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe';" ^
  "$Chrome2 = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Google\\Chrome\\Application\\chrome.exe';" ^
  "$Chrome3 = Join-Path $env:LOCALAPPDATA 'Google\\Chrome\\Application\\chrome.exe';" ^
  "$BrowserExe = $null;" ^
  "foreach ($c in @($Edge1, $Edge2, $Chrome1, $Chrome2, $Chrome3)) { if ($c -and (Test-Path $c)) { $BrowserExe = $c; break } }" ^
  "$Wsh = New-Object -ComObject WScript.Shell;" ^
  "$DesktopPath = [Environment]::GetFolderPath('Desktop');" ^
  "$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'Fluke Thermal Studio';" ^
  "if (-not (Test-Path $StartMenuDir)) { New-Item -ItemType Directory -Path $StartMenuDir -Force | Out-Null };" ^
  "$Targets = @((Join-Path $DesktopPath 'Fluke Thermal Studio.lnk'), (Join-Path $StartMenuDir 'Fluke Thermal Studio.lnk'));" ^
  "foreach ($Lnk in $Targets) {" ^
  "  $Shortcut = $Wsh.CreateShortcut($Lnk);" ^
  "  if ($BrowserExe) {" ^
  "    $Shortcut.TargetPath = $BrowserExe;" ^
  "    $Shortcut.Arguments = '--app=\"' + $HtmlUri + '\" --user-data-dir=\"' + $InstallDir + '\\profile\"';" ^
  "  } else {" ^
  "    $Shortcut.TargetPath = $HtmlPath;" ^
  "  }" ^
  "  $Shortcut.WorkingDirectory = $InstallDir;" ^
  "  $Shortcut.Description = 'Fluke Thermal Studio - Offline Radiometric Workbench';" ^
  "  ${iconLine};" ^
  "  $Shortcut.Save();" ^
  "}"

echo.
echo [OK] Fluke Thermal Studio has been installed!
echo  - Desktop shortcut created: Fluke Thermal Studio
echo  - Start Menu shortcut created: Fluke Thermal Studio
echo  - Runs 100%% offline with no internet required.
echo.
set /p LAUNCH_NOW="Launch Fluke Thermal Studio now? (Y/N): "
if /I "%LAUNCH_NOW%"=="Y" (
  start "" "%LOCALAPPDATA%\\FlukeThermalStudio\\Fluke_Thermal_Studio.html"
)
exit /b 0
`);
}

function buildWindowsUninstallBat(): string {
  return toCrlf(`@echo off
setlocal EnableExtensions
title Fluke Thermal Studio - Uninstaller

set "INSTALL_DIR=%LOCALAPPDATA%\\FlukeThermalStudio"
set "DESKTOP_LNK=%USERPROFILE%\\Desktop\\Fluke Thermal Studio.lnk"
set "START_DIR=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Fluke Thermal Studio"

echo Removing Fluke Thermal Studio shortcuts and local program files...
if exist "%DESKTOP_LNK%" del /F /Q "%DESKTOP_LNK%"
if exist "%START_DIR%" rmdir /S /Q "%START_DIR%"
if exist "%INSTALL_DIR%" rmdir /S /Q "%INSTALL_DIR%"

echo.
echo [OK] Fluke Thermal Studio has been uninstalled from this PC.
pause
exit /b 0
`);
}

function buildMacLinuxInstallSh(): string {
  return `#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_HTML="$SCRIPT_DIR/Fluke_Thermal_Studio.html"

if [ ! -f "$SRC_HTML" ]; then
  echo "Error: Fluke_Thermal_Studio.html not found next to Install_Mac_Linux.sh"
  exit 1
fi

OS_NAME="$(uname -s)"

if [ "$OS_NAME" = "Darwin" ]; then
  APP_DIR="$HOME/Applications/Fluke Thermal Studio.app"
  CONTENTS="$APP_DIR/Contents"
  mkdir -p "$CONTENTS/MacOS" "$CONTENTS/Resources"
  cp "$SRC_HTML" "$CONTENTS/Resources/Fluke_Thermal_Studio.html"

  cat > "$CONTENTS/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Fluke Thermal Studio</string>
  <key>CFBundleDisplayName</key>
  <string>Fluke Thermal Studio</string>
  <key>CFBundleIdentifier</key>
  <string>com.flukethermalstudio.offline</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
</dict>
</plist>
PLIST

  cat > "$CONTENTS/MacOS/launch" <<'LAUNCH'
#!/usr/bin/env bash
RES_DIR="$(cd "$(dirname "$0")/../Resources" && pwd)"
HTML_PATH="$RES_DIR/Fluke_Thermal_Studio.html"
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="file://$HTML_PATH"
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="file://$HTML_PATH"
else
  open "$HTML_PATH"
fi
LAUNCH
  chmod +x "$CONTENTS/MacOS/launch"
  echo "Installed macOS app bundle to: $APP_DIR"
else
  INSTALL_DIR="$HOME/.local/share/FlukeThermalStudio"
  APPS_DIR="$HOME/.local/share/applications"
  mkdir -p "$INSTALL_DIR" "$APPS_DIR"
  cp "$SRC_HTML" "$INSTALL_DIR/Fluke_Thermal_Studio.html"
  if [ -f "$SCRIPT_DIR/icon.svg" ]; then
    cp "$SCRIPT_DIR/icon.svg" "$INSTALL_DIR/icon.svg"
    ICON_PATH="$INSTALL_DIR/icon.svg"
  else
    ICON_PATH="utilities-system-monitor"
  fi

  DESKTOP_FILE="$APPS_DIR/fluke-thermal-studio.desktop"
  cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Fluke Thermal Studio
Comment=Precision radiometric thermal image editor and analysis workbench
Exec=xdg-open "$INSTALL_DIR/Fluke_Thermal_Studio.html"
Icon=$ICON_PATH
Terminal=false
Categories=Graphics;Science;Engineering;
EOF
  chmod +x "$DESKTOP_FILE"
  if [ -d "$HOME/Desktop" ]; then
    cp "$DESKTOP_FILE" "$HOME/Desktop/Fluke_Thermal_Studio.desktop"
    chmod +x "$HOME/Desktop/Fluke_Thermal_Studio.desktop"
  fi
  echo "Installed Fluke Thermal Studio to $INSTALL_DIR and added application launcher."
fi
`;
}

function buildReadmeTxt(): string {
  return toCrlf(`FLUKE THERMAL STUDIO - OFFLINE HTML & PC INSTALLER
=====================================================

1. PORTABLE SINGLE-FILE HTML APP (NO INSTALL NEEDED)
   - Double-click "Fluke_Thermal_Studio.html" anywhere (PC, Mac, Linux, or USB drive).
   - It opens directly in your browser and runs 100% offline with full .is2 editing,
     batch import/export, digital enhancement, and Word (.doc) / ZIP reporting.

2. WINDOWS PC INSTALLER (DESKTOP & START MENU APP)
   a) Extract ALL files from this ZIP archive into a folder.
   b) Double-click "Install_Windows_PC.bat".
   c) The installer copies the app to %LOCALAPPDATA%\\FlukeThermalStudio and creates
      Desktop and Start Menu shortcuts ("Fluke Thermal Studio") that launch in a
      dedicated standalone app window (using Microsoft Edge or Google Chrome app mode).
   d) To remove later, run "Uninstall_Windows_PC.bat".

3. MACOS / LINUX INSTALLER
   a) Extract all files from this ZIP archive.
   b) Open Terminal in the extracted folder and run:
        chmod +x Install_Mac_Linux.sh && ./Install_Mac_Linux.sh
   c) On macOS this creates "~/Applications/Fluke Thermal Studio.app".
      On Linux this creates a Desktop & Application Menu entry.
`);
}

export async function downloadPcInstallerZip(): Promise<void> {
  const [html, icons] = await Promise.all([
    getStandaloneHtmlContent(),
    fetchIconBytes(),
  ]);

  const zip = new JSZip();
  zip.file('Fluke_Thermal_Studio.html', html);
  zip.file('README.txt', buildReadmeTxt());
  zip.file('Uninstall_Windows_PC.bat', buildWindowsUninstallBat());

  let hasIco = false;
  if (icons.png192) {
    zip.file('fluke_thermal.ico', wrapPngAsIco(icons.png192));
    hasIco = true;
  }
  if (icons.svgText) {
    zip.file('icon.svg', icons.svgText);
  }

  zip.file('Install_Windows_PC.bat', buildWindowsInstallBat(hasIco));
  zip.file('Install_Mac_Linux.sh', buildMacLinuxInstallSh(), {
    unixPermissions: '755',
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });
  triggerDownload(blob, 'Fluke_Thermal_Studio_PC_Installer.zip');
}
