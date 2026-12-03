# Trothen v208: updated help videos show at once

You said the shared ride video did not update.

## Why

The new videos were on the server. But **every help video was kept by phones and browsers for a day, under the same file name** (for example help-rides.mp4). So anyone who had watched a video before kept getting their stored copy of the old one, for up to a day after an update.

## What I changed

- **The list of help videos now gives each video and its picture a fingerprint** taken from the file itself. The app asks for the video with that fingerprint.
- **A video recorded again gets a new fingerprint**, so every phone and browser fetches the new one straight away. An unchanged video is still kept, so it doesn't use data twice.
- **A video asked for without a fingerprint** (an old link) is checked with the server every time.

The team's Admin videos already worked this way, through their private links that change each time.

## What to do once it is live

On your phone, close Trothen and open it again, then open Help videos. "Give shared rides" and the updated "Book a ride" and "Drive for Trothen" play the new versions. Nobody needs to clear anything.

## What I checked

- **On a phone and a laptop, the shared rides video is asked for with its fingerprint**, which matches the file, and there are no page errors.
- **The server keeps a fingerprinted video for a year, and checks an unfingerprinted one each time.**

## Before you run this

You need v207 live first (finish_v207.bat). This package holds only the files changed since, so it is small. If v207 is missing, finish_v208.bat stops and tells you.
