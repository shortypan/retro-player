"""Builds the published site: copies the page files and writes songs/songs.json.

Songs come from the newest GitHub Release (downloaded into _site/songs by the workflow),
or, if playlist.json in the repo lists songs with a "url", from wherever those links point.
"""
import json, re, shutil, sys
from pathlib import Path

label = sys.argv[1] if len(sys.argv) > 1 else ""
out = Path("_site")
songs_dir = out / "songs"
songs_dir.mkdir(parents=True, exist_ok=True)
for name in ["index.html", "style.css", "app.js"]:
    shutil.copy(name, out / name)

AUDIO = re.compile(r"\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$", re.I)

def natural(s):
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", s)]

playlist = Path("playlist.json")
external = []
if playlist.exists():
    data = json.loads(playlist.read_text() or "[]")
    external = data.get("songs", []) if isinstance(data, dict) else data
    if isinstance(data, dict) and data.get("label"):
        label = data["label"]

if external:
    songs = external
else:
    files = sorted((p.name for p in songs_dir.iterdir() if AUDIO.search(p.name)), key=natural)
    songs = [{"file": f} for f in files]
    for p in songs_dir.iterdir():  # drop anything that isn't music
        if not AUDIO.search(p.name):
            p.unlink()

(songs_dir / "songs.json").write_text(json.dumps({"label": label, "songs": songs}, indent=1))
print(f"{len(songs)} songs, label={label!r}")
