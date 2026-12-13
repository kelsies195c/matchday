#!/usr/bin/env bash
# peek.sh MASTER OUT.jpg t1 t2 ... : a contact sheet (3 wide) of frames at the given times
set -e
m=$1; out=$2; shift 2
tmp=$(mktemp -d)
i=0
for t in "$@"; do
  nice -n 19 ffmpeg -v error -y -ss "$t" -i "$m" -frames:v 1 -vf "scale=640:-2,drawbox=x=0:y=0:w=90:h=28:color=black@0.6:t=fill" "$tmp/$(printf %02d $i).png"
  i=$((i+1))
done
nice -n 19 ffmpeg -v error -y -pattern_type glob -i "$tmp/*.png" -vf "tile=3x$(( (i+2)/3 )):padding=6:color=white" "$out"
rm -rf "$tmp"
