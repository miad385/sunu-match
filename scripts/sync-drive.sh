#!/usr/bin/env bash
# Miroir des livrables vers Google Drive. Le code reste sur GitHub : on ne synchronise
# PAS node_modules, ni les vidéos, ni les Parquet.
set -euo pipefail
REMOTE="${RCLONE_REMOTE:-gdrive}:eAfricaVision"

rclone sync ./docs      "$REMOTE/docs"      --progress --exclude ".DS_Store"
rclone sync ./supabase  "$REMOTE/supabase"  --progress
git bundle create "/tmp/eav-$(date +%F).bundle" --all
rclone copy "/tmp/eav-$(date +%F).bundle" "$REMOTE/releases"
echo "Miroir Drive à jour : $REMOTE"
