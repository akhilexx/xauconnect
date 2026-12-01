#!/usr/bin/env bash
# Assemble the six professionally composed live captures. Does not publish anything.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  printf 'Usage: bash %s <production-folder> <new-output.mp4>\n' "$0" >&2
  exit 2
fi

input_dir="$1"
output_path="$2"
if [[ -e "$output_path" ]]; then
  printf 'Choose a new output path: %s\n' "$output_path" >&2
  exit 2
fi

# The eight-frame overlaps sit just before the next chapter boundary.
scenes=(01-hook 02-entry 03-result 04-amount 05-handoff 06-close)
lengths=(12.267 18.267 45.267 27.267 40.267 20)
offsets=(12 30 75 102 142)
inputs=()
graph=""
for i in "${!scenes[@]}"; do
  source_file="$input_dir/${scenes[$i]}.mp4"
  if [[ ! -f "$source_file" ]]; then
    printf 'Missing composed scene: %s\n' "$source_file" >&2
    exit 2
  fi
  duration="$(ffprobe -v error -show_entries format=duration -of default=nk=1:nw=1 "$source_file")"
  awk -v actual="$duration" -v needed="${lengths[$i]}" 'BEGIN { exit !(actual + 0.005 >= needed) }' || {
    printf '%s must have %.3f seconds of footage or readable holds.\n' "$source_file" "${lengths[$i]}" >&2
    exit 2
  }
  inputs+=(-i "$source_file")
  graph+="[${i}:v]fps=30,scale=2560:1440:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=2560:1440:(ow-iw)/2:(oh-ih)/2:color=0xf8f9fa,setsar=1,format=yuv420p,settb=AVTB,trim=duration=${lengths[$i]},setpts=PTS-STARTPTS[s${i}];"
done

narration="$input_dir/narration.wav"
if [[ ! -f "$narration" ]]; then
  printf 'Missing finished English narration: %s\n' "$narration" >&2
  exit 2
fi
inputs+=(-i "$narration")
previous="s0"
for i in "${!offsets[@]}"; do
  next=$((i + 1))
  graph+="[${previous}][s${next}]xfade=transition=fade:duration=0.266667:offset=${offsets[$i]}[blend${next}];"
  previous="blend${next}"
done
graph+="[6:a]loudnorm=I=-16:LRA=7:TP=-1,aresample=48000,apad,atrim=duration=162[a]"

ffmpeg -hide_banner -nostdin -n "${inputs[@]}" -filter_complex "$graph" \
  -map "[${previous}]" -map '[a]' -t 162 -c:v libx264 -preset medium -crf 18 \
  -r 30 -pix_fmt yuv420p -c:a aac -b:a 256k -ar 48000 -movflags +faststart "$output_path"

duration="$(ffprobe -v error -show_entries format=duration -of default=nk=1:nw=1 "$output_path")"
awk -v actual="$duration" 'BEGIN { exit !(actual >= 160 && actual <= 180) }' || {
  printf 'Unexpected final duration: %s seconds\n' "$duration" >&2
  exit 1
}
printf 'Rendered %s (%s seconds). Watch through before uploading.\n' "$output_path" "$duration"
