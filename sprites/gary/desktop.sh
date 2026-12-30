#!/bin/bash
# Gary's desktop. Starts from nothing every time: a copied disk brings files, never a running screen.
set -u
export DISPLAY=:1 HOME=${HOME:-/home/sprite} GSETTINGS_BACKEND=keyfile NO_AT_BRIDGE=1 GTK_A11Y=none
HERE=$(cd "$(dirname "$0")" && pwd)
DESK=${GARY_HOME:-$HOME/gary-desk}
NAME=${SPRITE_NAME:-$(hostname)}
W=1120; H=700
mkdir -p "$DESK" "$HOME/.config/openbox"; touch "$DESK/notebook.txt"
# Leftovers from the computer this was copied from.
rm -rf /tmp/.X1-lock /tmp/.X11-unix/X1 "$HOME"/.chrome-gary/Singleton* "$HOME"/.chrome-gary/Default/Sessions "$HOME"/.chrome-gary/Default/Current* "$HOME"/.chrome-gary/Default/Last*

# Nobody watching can type, click or paste. The relay in front drops those too.
Xvnc :1 -geometry ${W}x${H} -depth 24 -rfbport 5900 -localhost=1 -SecurityTypes None -AlwaysShared \
  -AcceptKeyEvents=0 -AcceptPointerEvents=0 -AcceptCutText=0 -SendCutText=0 -SendPrimary=0 -AcceptSetDesktopSize=0 -FrameRate 20 >/tmp/xvnc.log 2>&1 &
XVNC=$!
for _ in $(seq 100); do xdpyinfo >/dev/null 2>&1 && break; sleep 0.05; done
xsetroot -solid '#aebdb1'

case "$NAME" in
  take-*) TAG=$(echo "$NAME" | sed -E 's/^take-//; s/-(gary|linda)$//' | tr a-z A-Z); UNDER="COPIED $(date -u +%H:%M:%S) UTC";;
  *) TAG="MASTER"; UNDER="NOT FOR VISITORS";;
esac
# What the original left on his desk this morning: a note on the screen, and today's adverts.
LIFE=${GARY_LIFE:-$HOME/gary-life}; STICKY=(); PAGE="$HERE/pages/mowers.html"
if [ -s "$LIFE/sticky.txt" ]; then
  # Drawn as plain text: no backslashes, percent signs or @ for ImageMagick to act on.
  NOTE=$(tr -cd "[:alnum:] .,?!'£-" < "$LIFE/sticky.txt" | fold -s -w 26 | head -2)
  HAND=$(fc-match -f '%{file}' 'Patrick Hand')
  STICKY=(-fill '#f7d85c' -draw "polygon 836,612 1092,606 1096,692 840,698" -fill '#2b2a1e' -font "$HAND" -pointsize 25 -annotate +854+651 "$NOTE")
fi
[ -s "$LIFE/mowers.html" ] && PAGE="$LIFE/mowers.html"
magick -size ${W}x${H} xc:'#aebdb1' -fill '#a3b3a7' -draw "rectangle 0,610 $W,$H" \
  -fill '#f4f1e6' -stroke '#22281f' -strokewidth 2 -draw "roundrectangle 24,628 330,684 6,6" -stroke none \
  -fill '#22281f' -font Liberation-Sans-Bold -pointsize 22 -annotate +40+653 "ASSET $TAG" -font Liberation-Sans -pointsize 13 -annotate +40+673 "$UNDER" \
  -fill '#e8590c' -draw "rectangle 300,628 330,684" "${STICKY[@]}" /tmp/wall.png 2>/tmp/wall.log && feh --no-fehbg --bg-fill /tmp/wall.png

openbox >/tmp/openbox.log 2>&1 &
mkdir -p "$HOME/.config/glib-2.0/settings"
cat > "$HOME/.config/glib-2.0/settings/keyfile" <<'K'
[org/xfce/mousepad/preferences/view]
font-name='Patrick Hand 20'
use-default-monospace-font=false
word-wrap=true
color-scheme='none'
[org/xfce/mousepad/preferences/window]
menubar-visible=false
statusbar-visible=false
toolbar-visible=false
K
# If his notebook ever closes, he opens it again.
( while :; do mousepad --disable-server "$DESK/notebook.txt" >>/tmp/mousepad.log 2>&1; echo "$(date -u +%FT%TZ) notebook closed" >> /tmp/desk-ready; sleep 0.3
    ( for _ in $(seq 40); do B=$(xdotool search --onlyvisible --name notebook | head -1); [ -n "$B" ] && xdotool windowsize --sync "$B" 520 560 windowmove "$B" 30 34 && break; sleep 0.05; done ) & done ) &
google-chrome-stable --user-data-dir="$HOME/.chrome-gary" --app="file://$PAGE" --no-first-run --no-default-browser-check --disable-gpu --disable-extensions --disable-sync \
  --disable-background-networking --disable-component-update --disable-session-crashed-bubble --hide-crash-restore-bubble --noerrdialogs --password-store=basic --window-size=516,540 --window-position=574,60 >/tmp/chrome.log 2>&1 &
# The notebook goes on top once both are up.
for _ in $(seq 80); do xdotool search --onlyvisible --name notebook >/dev/null 2>&1 && break; sleep 0.05; done
BOOK=$(xdotool search --onlyvisible --name notebook | head -1)
xdotool windowsize --sync "$BOOK" 520 560 windowmove "$BOOK" 30 34
echo "$(date -u +%FT%T.%3NZ) desk ready" >> /tmp/desk-ready
( for _ in $(seq 60); do xdotool search --onlyvisible --name mower >/dev/null 2>&1 && break; sleep 0.1; done; xdotool search --name notebook windowactivate; echo "$(date -u +%FT%T.%3NZ) browser ready" >> /tmp/desk-ready ) &
wait $XVNC
