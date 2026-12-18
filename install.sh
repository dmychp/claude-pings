#!/bin/bash
# Builds the pings and installs them into ~/.claude/hooks. Run again after any change.
# The files it replaces go to ~/.claude/hooks/backup-<time>.
set -euo pipefail
cd "$(dirname "$0")"
H="$HOME/.claude/hooks"

mkdir -p build "$H/focus"
swiftc -O -o build/cc-popup src/cc-popup.swift & card=$!
swiftc -O -o build/screen-fx src/screen-fx.swift & glow=$!
wait $card; wait $glow

B="$H/backup-$(date +%Y%m%d-%H%M%S)"
for f in hooks/*.mjs build/cc-popup build/screen-fx; do
  old="$H/$(basename "$f")"
  if [ -e "$old" ] && ! cmp -s "$f" "$old"; then mkdir -p "$B"; mv "$old" "$B/"; fi
  cp "$f" "$H/"
done
[ -d "$H/sounds" ] || cp -R sounds "$H/sounds"
echo "Installed into $H"

# The VS Code / Cursor extension: a .vsix is just a zip.
V="$(mktemp -d)"
mkdir "$V/extension" && cp vscode/* "$V/extension/"
cat > "$V/extension.vsixmanifest" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="claude-pings" Version="1.0.0" Publisher="local"/>
    <DisplayName>Claude pings</DisplayName>
    <Description xml:space="preserve">Opens the exact terminal a Claude Code ping came from.</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.80.0"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>
X
cat > "$V/[Content_Types].xml" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="js" ContentType="application/javascript"/><Default Extension="vsixmanifest" ContentType="text/xml"/></Types>
X
rm -f build/claude-pings.vsix
(cd "$V" && zip -qr - .) > build/claude-pings.vsix
for editor in code cursor; do
  if command -v "$editor" >/dev/null; then "$editor" --install-extension "$PWD/build/claude-pings.vsix" --force; fi
done

grep -q notify-done.mjs "$HOME/.claude/settings.json" 2>/dev/null || cat <<'X'

One step left. Add this to ~/.claude/settings.json:
  "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "node \"$HOME/.claude/hooks/notify-done.mjs\"", "async": true }] }] }
X
