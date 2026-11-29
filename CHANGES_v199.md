# Trothen v199: the ride maps in colour

You sent the "Find drivers near me" map and asked for it in colour. Since v193 the ride and delivery maps were grey, in the style of the ride app you showed me. They are now in full colour:
- parks and cemeteries green;
- water blue;
- main roads in their usual colours.

This covers every ride and delivery map:
- "Find drivers near me";
- choosing a ride;
- the live trip screen;
- the rider's live map;
- the driver's maps.

The other maps in Trothen were already in colour.

What stays from v193: the route in black and the vehicles on top.

## Each map service

How it looks depends on the map service set on Render:
- **OpenStreetMap** (today): its normal colour map.
- **Mapbox** (`MAPBOX_TOKEN`): its "Streets" map in colour (it was "Light", in greys).
- **Google Maps** (`GOOGLE_MAPS_API_KEY`): Google's own colours. Shop, business and bus-stop icons stay hidden, so the route and the drivers stand out.

## This package includes v198

If you haven't run finish_v198.bat yet, you don't need to: this package carries everything from v198 as well. Run only finish_v199.bat.

## What I checked

- The trip screen, phone and laptop (21 checks): the map is in colour, with no page errors.
- Drivers near me and automatic matching (21).
- v198's checks (33).
