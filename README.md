# Retro Player

A skinnable, old-school desktop-style music player with a visualizer and a synth, published with GitHub Pages.

## Putting up this week's songs (about 2 minutes, on a computer)

1. Open this repository on github.com and click **Releases** (right-hand side), then **Draft a new release**.
2. Click **Choose a tag**, type a name for the week such as `week-2026-12-21`, and click **Create new tag**.
3. In **Release title**, type what the playlist header should say, for example `Week of Dec 21`.
4. Drag this week's MP3 files into the box at the bottom that says *Attach binaries*. Wait until every file has finished uploading.
5. Click **Publish release**.

That's it. Within a couple of minutes the site shows the new songs, and the previous weeks' releases and their songs are deleted automatically. You can watch progress on the **Actions** tab.

Tips:

- Songs play in file-name order. Start names with numbers (`01 First song.mp3`, `02 Next one.mp3`) to set the order. The number is hidden on the page.
- Each file can be up to 2 GB, so normal MP3s are fine.
- If you'd rather keep a week as a draft first, use **Save draft** and publish it later. Drafts are never shown or deleted.
- To fix a mistake in the current week, edit that release (add or remove files) and click **Update release**. The site refreshes.

Songs live in Releases instead of the code, so the repository stays small no matter how many weeks go by.

## Using songs hosted somewhere else (optional)

Put a `playlist.json` file in the repository, and the site uses it instead of the release:

```json
{
  "label": "Week of Dec 21",
  "songs": [
    { "title": "Night Drive", "url": "https://example.com/music/night-drive.mp3" }
  ]
}
```

For the visualizer to react to those songs, the host has to allow cross-site reads (CORS). If it doesn't, the songs still play, just without the visuals.

## Files

- `index.html`, `style.css`, `app.js`: the whole site. No build tools needed.
- `.github/workflows/publish.yml`: publishes the site and the newest release's songs.
