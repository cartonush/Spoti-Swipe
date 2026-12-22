# Spoti-Swipe

An iPhone-first Hebrew PWA for understanding a Spotify playlist and deciding which discoveries belong in it.

## Current starter
- Responsive RTL interface designed for iPhone and desktop.
- Playlist link entry and an interactive sample playlist.
- Playlist overview, suggestion queue, save-for-later list, and local persistence.
- Highlight-segment selection UI, with an explicit note that timestamps need a reliable source or user confirmation.
- PWA manifest, install icon, and offline shell caching.

## Run locally

```sh
npm install
npm run dev
```

## Spotify connection
The current interface uses sample data. Live playlist import, OAuth, adding tracks, and Web Playback SDK need a registered Spotify app and its client ID/callback URL. Playback and playlist endpoint access also depend on Spotify account and app permissions.

## GitHub Pages

Pushes to `main` build the PWA and publish it through GitHub Actions. In the repository settings, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** once. The expected site URL is `https://cartonush.github.io/Spoti-Swipe/`.
