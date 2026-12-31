`images-b.mp4` : 3 secondes de `mire.webm` et de `bip.wav`, avec images B, cadence variable (image n retirée si
n mod 7 = 3 ou n mod 11 = 5) et son AAC. Chromium ne sait pas produire ces trois choses. Fabriqué une fois, à la main :

```
ffmpeg -t 3 -i mire.webm -t 3 -i bip.wav -map 0:v -map 1:a \
  -vf "select='not(eq(mod(n,7),3)+eq(mod(n,11),5))',scale=320:180" -fps_mode vfr \
  -c:v libx264 -bf 3 -b_strategy 0 -g 45 -crf 26 -pix_fmt yuv420p -c:a aac -b:a 96k -map_metadata -1 images-b.mp4
```
