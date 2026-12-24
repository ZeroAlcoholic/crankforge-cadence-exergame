# Audio sources

All files here were downloaded from the sources below, then cut, loudness-matched and re-encoded
to MP3 by `scripts/encode-audio.sh`. Music: −20 LUFS, 112 kbps stereo. Clips: −16 LUFS, 96 kbps mono.

## Music — CC0 1.0 (public domain), by MintoDog, OpenGameArt "For Racing Game" series

| File | Source track | Page |
|---|---|---|
| alpine-main.mp3 / alpine-final.mp3 | Sky Blue Street (165 / climax 180 BPM) | https://opengameart.org/content/sky-blue-street |
| canyon-main.mp3 / canyon-final.mp3 | Pure Raceway (160 / climax 175 BPM) | https://opengameart.org/content/pure-raceway |
| glacier-main.mp3 / glacier-final.mp3 | Darkness Road remake (165 / climax 180 BPM) | https://opengameart.org/content/darkness-road |
| neon-main.mp3 / neon-final.mp3 | Neon Sign Circuit (145 / climax 160 BPM) | https://opengameart.org/content/neon-sign-circuit |
| menu.mp3 | Racing Game Menu (165 BPM) | https://opengameart.org/content/racing-game-menu |

Tempo check: each file's length is a whole number of beats at its tempo, and note onsets above
6 kHz, folded over the eighth note, fall 0 to 6 ms after the grid that starts at 0 s. The tempos
are registered in `src/web/audio/music-tracks.js` (`TRACK_BPM`).

## Clips — Mixkit Sound Effects Free License (free for personal and commercial use, no attribution required)

| File | Mixkit sound (id) |
|---|---|
| finish.mp3 | Game level completed (2059) |
| crowd-cheer.mp3 | Huge crowd cheering victory (462) |
| record.mp3 | Winning chimes (2015) |
| medal.mp3 | Payout award (1934) |
| fail.mp3 | Player losing or failing (2042) |
| caught.mp3 | Arcade game explosion (1699) |
| escape-cheer.mp3 | Male crowd cheering short (459) |
| nitro.mp3 | Speeding swoosh (1484) |
| overtake.mp3 | Fast car drive by (1538) |
| pickup.mp3 | Bonus earned in video game (2058) |
| final-lap.mp3 | Medieval show fanfare announcement (226) |
| hoop.mp3 | Winning a coin, video game (2069) |
| objective.mp3 | Game success alert (2039) |

Licence page: https://mixkit.co/license/#sfxFree
