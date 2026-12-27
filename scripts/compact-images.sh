#!/bin/sh
# School images are derived from the credited originals in public/schools.
# Proportional resampling only. See photos.json for individual CC terms.
set -eu
mkdir -p public/thumb
for src in public/schools/*.jpg; do
  name=$(basename "$src" .jpg)
  convert "$src" -auto-orient -resize '216x162>' -quality 81 "public/thumb/$name.webp"
done
convert artwork/0.webp -resize '2200x>' -quality 85 public/base.webp
convert artwork/coast.webp -resize '960x>' -quality 86 public/banner.webp
convert artwork/islands.webp -resize '576x>' -quality 84 public/regions.webp
convert artwork/campuses.webp -resize '810x>' -quality 86 public/symbols.webp
