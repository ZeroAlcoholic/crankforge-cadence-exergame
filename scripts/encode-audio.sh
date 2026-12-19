#!/usr/bin/env bash
# Re-creates src/web/assets/audio from the original downloads (see SOURCES.md).
# usage: FF=<path to ffmpeg> bash scripts/encode-audio.sh
# Downloads go to .tmp/audio-src (gitignored).
set -euo pipefail
cd "$(dirname "$0")/.."
FF="${FF:?set FF to an ffmpeg binary}"
S=.tmp/audio-src
O=src/web/assets/audio
mkdir -p "$S/mk" "$O/music" "$O/sfx"
OGA=https://opengameart.org/sites/default/files
for f in sky_blue_street_bpm165.mp3 sky_blue_street_climax_bpm180.mp3 pure_raceway_bpm160.mp3 pure_raceway_climax_bpm175.mp3 \
         darkness_road_remake_bpm165.mp3 darkness_road_climax_remake_bpm180.mp3 neon_sign_circuit_bpm145_0.ogg \
         neon_sign_circuit_climax_bpm160_0.ogg racing_game_menu_bpm165.mp3; do
  [ -f "$S/$f" ] || curl -sfL -o "$S/$f" "$OGA/$f"
done
for id in 2059 462 2015 1934 2042 1699 459 1484 1538 2058 226 2069 2039; do
  [ -f "$S/mk/$id.mp3" ] || curl -sfL -o "$S/mk/$id.mp3" "https://assets.mixkit.co/active_storage/sfx/$id/$id-preview.mp3"
done

music() { "$FF" -v error -y -i "$S/$1" -af "loudnorm=I=-20:TP=-2:LRA=11" -ar 44100 -ac 2 -b:a 112k "$O/music/$2.mp3"; }
music sky_blue_street_bpm165.mp3 alpine-main;          music sky_blue_street_climax_bpm180.mp3 alpine-final
music pure_raceway_bpm160.mp3 canyon-main;             music pure_raceway_climax_bpm175.mp3 canyon-final
music darkness_road_remake_bpm165.mp3 glacier-main;    music darkness_road_climax_remake_bpm180.mp3 glacier-final
music neon_sign_circuit_bpm145_0.ogg neon-main;        music neon_sign_circuit_climax_bpm160_0.ogg neon-final
music racing_game_menu_bpm165.mp3 menu

# id name max-seconds: leading silence removed (so the clip lands on the moment), cut, faded out.
sfx() {
  local fade; fade=$(awk "BEGIN{print ($3 > 0.6) ? $3 - 0.6 : 0}")
  "$FF" -v error -y -i "$S/mk/$1.mp3" \
    -af "silenceremove=start_periods=1:start_threshold=-45dB,atrim=0:$3,afade=t=out:st=$fade:d=0.6,loudnorm=I=-16:TP=-1.5" \
    -ar 44100 -ac 1 -b:a 96k "$O/sfx/$2.mp3"
}
sfx 2059 finish 3.6; sfx 462 crowd-cheer 5; sfx 2015 record 2.7; sfx 1934 medal 3; sfx 2042 fail 2
sfx 1699 caught 1.8; sfx 459 escape-cheer 2.6; sfx 1484 nitro 2.5; sfx 1538 overtake 2.4
sfx 2058 pickup 1.7; sfx 226 final-lap 3.6; sfx 2069 hoop 1.1; sfx 2039 objective 2
