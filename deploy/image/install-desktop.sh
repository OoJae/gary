#!/bin/bash
# Run once, on the mold, while it can still reach the internet. Everything here is copied into every Gary.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends tigervnc-standalone-server openbox mousepad xdotool x11-xserver-utils x11-utils feh imagemagick dbus-x11 \
  fonts-liberation2 fonts-noto-color-emoji ca-certificates curl >/dev/null
if ! command -v google-chrome-stable >/dev/null; then
  curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  sudo apt-get install -y -qq --no-install-recommends /tmp/chrome.deb >/dev/null; rm -f /tmp/chrome.deb
fi
# Handwriting, for the notebook only. Open licence (SIL OFL).
mkdir -p ~/.local/share/fonts
[ -f ~/.local/share/fonts/PatrickHand-Regular.ttf ] || curl -fsSL -o ~/.local/share/fonts/PatrickHand-Regular.ttf https://github.com/google/fonts/raw/main/ofl/patrickhand/PatrickHand-Regular.ttf
fc-cache -f
echo "desktop installed: $(Xvnc -version 2>&1 | head -1), $(google-chrome-stable --version)"
