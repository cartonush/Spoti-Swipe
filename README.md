# Spoti-Swipe

An iPhone-first Hebrew PWA for reviewing a Spotify playlist, spotting duplicate versions, discovering related tracks, and adding picks back to Spotify.

## Features

- Spotify Authorization Code with PKCE. The app never sees or stores the user's Spotify password.
- Imports playlist items through the Spotify Web API, including private playlists visible to the connected account.
- Lists the account’s playlists and creates a new public or private playlist for the connected Spotify account.
- Shows artist counts, available artist genres, duplicate candidates, and an official Spotify embed.
- Searches Spotify's catalog for suggestions based on prominent playlist artists and available genres.
- Saves tracks to the chosen Spotify playlist, or puts them in a local “Maybe” queue. Both suggestion and Maybe views use one embedded track at a time. Search results are paginated; adding requires a successful API response.
- Saves app state locally on the device. There is no Spoti-Swipe account.

## Spotify app setup

1. Create a Spotify app in the Spotify Developer Dashboard.
2. Add this Redirect URI exactly: `https://cartonush.github.io/Spoti-Swipe/`
3. Either add a GitHub Actions repository variable named `SPOTIFY_CLIENT_ID`, or enter the Client ID once in the app's Settings screen.
4. The workflow exposes the repository variable to Vite at build time as `VITE_SPOTIFY_CLIENT_ID`.

The Client ID is public by design for a browser app; do not add a Client Secret. OAuth uses PKCE. Spotify’s Personal tier requires the app owner to have Premium; account access is controlled by the app’s Spotify Dashboard. The app must be Business tier to serve arbitrary Spotify users.

Spotify currently restricts Recommendations, Audio Features, Audio Analysis, and related-artist endpoints for new integrations. Suggestions here use Spotify catalog search with playlist artist and available genre terms. Spotify's API does not provide a dependable “most important chorus timestamp” for a track, so the app uses Spotify's official embed and does not claim to auto-select a chorus.

## Run locally

```sh
npm install
VITE_SPOTIFY_CLIENT_ID=your_client_id npm run dev
```

## GitHub Pages

Pushes to `main` build the PWA and publish it through GitHub Actions. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The expected site URL is `https://cartonush.github.io/Spoti-Swipe/`.
