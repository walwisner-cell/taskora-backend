# Trothen v215: faster address lookups

## Why I made this change

System Check said "Pages answer quickly" needed watching: the address lookup (GET /api/geo/place-name) took over 3 seconds four times, up to 6.7 seconds. This lookup turns a map pin into a street address, for example "Tubman Boulevard, Sinkor, Monrovia". It uses OpenStreetMap's free address service, which allows one question a second and is sometimes slow. Trothen waited its turn, then up to 5 seconds for an answer.

## What I changed (src/place-name.js)
- **Pins within about 11 metres share one answer.** Before, pins only shared an answer if they were within about 1 metre. A phone's live position moves a few metres at a time while the street address stays the same, so Trothen now asks far less often.
- **Two screens asking about the same spot at once share one question.**
- **When the service fails or is slow, Trothen stops asking it for 2 minutes.** During that time it answers "not available" at once, so no screen is kept waiting. Nothing breaks: the Plus Code, the coordinates and the map link still show.
- **It gives up after 3.5 seconds** instead of 5.

## What would fix it for good (a setting, not code)
Give Trothen a paid or business address service, so it no longer depends on OpenStreetMap's free one. On Render → Environment, add one of these:
- `GOOGLE_MAPS_API_KEY`: Trothen already uses Google for addresses when this is set; or
- `REVERSE_GEOCODE_URL`: a service with the same answers, for example LocationIQ (`https://us1.locationiq.com/v1/reverse?key=YOUR_KEY`).

## Files
- src/place-name.js
- CHANGES_v215.md

## Tests
- 6 new checks against a stand-in address service:
  - a slow service is given up on in 3.5 seconds;
  - right after a failure, other screens are answered at once;
  - two screens asking about one spot share a single question;
  - a pin a few metres away reuses the answer;
  - a pin 300 metres away gets its own answer.
- The 69 server checks from v214 still pass.
