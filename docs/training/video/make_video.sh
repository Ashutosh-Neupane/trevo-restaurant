#!/bin/sh
# Records Trevo-Training.mp4 from the real screens, on a throwaway copy of the local site (deleted afterwards).
#   sh docs/training/video/make_video.sh        needs ffmpeg (brew install ffmpeg) and the bench running
set -eu
cd "$(dirname "$0")"
sh ../../../e2e/make_copy.sh | tail -1
trap 'sh ../../../e2e/drop_copy.sh >/dev/null' EXIT
docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - < ../../../e2e/setup_copy.py > ../../../e2e/creds.json 2>/dev/null
node record.mjs
python3 build.py
