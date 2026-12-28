# Platter

A turntable for your Spotify. Needs Chrome and Spotify Premium.

![Platter: a walnut turntable in front of a log fire](preview.png)

A Chrome extension with a real-time 3D room (three.js, custom flame, depth of field and anisotropic vinyl shading) that controls Spotify through its Web API. Sign in uses PKCE, so there is no server and no secret in the code.

## Install

1. Clone or download this repo, and keep the folder somewhere permanent. Chrome runs it from there.
2. Go to `chrome://extensions`, turn on Developer mode (top right), click Load unpacked, choose this folder.
3. Pin Platter from the puzzle-piece menu and click it. It opens on your second monitor if one is plugged in.
4. Follow the three steps on screen to connect Spotify.

Redirect URI for the Spotify dashboard: `https://bigmkmhlhafhkepiodcdkefpjkbjoieg.chromiumapp.org/`

## Use

- Drag a sleeve onto the platter to play it. Clicking a song does the same.
- Click an album or playlist to look inside, or drag it on whole.
- Drag the tonearm to skip through the song, or back to its rest to pause.
- Drag the record off the platter to stop.
- Click the fire to throw a log on. The Fire slider sets how big it burns.
- Drag the table or room to look around, scroll to move closer, double-click empty space to reset.
- Space: start or stop. Left and Right: previous and next. Up and Down: skip 10 seconds. F: full screen. C: hide the crate.

Sound comes out of the Spotify app, so keep it open.

## If it will not connect

- The redirect URI must match exactly, including the slash at the end.
- If Spotify says your user is not registered, add your own name and email under User Management in the dashboard.

## Files

- `scene.js`: the 3D room, lighting, flames and camera (three.js, in `lib`)
- `app.js`: dragging, crate, sound, syncing with Spotify
- `spotify.js`: sign in and API calls
- `background.js`: opens the window on the second monitor
- `demo.js`: made-up records for the demo

The Archivo font is under the licence in `fonts/OFL.txt`.
