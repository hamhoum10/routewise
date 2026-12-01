# RouteWise

Set where you are, add the places you want to go, and RouteWise finds the fastest order to visit them and draws the route on a map.

Works in any browser on desktop and phone, and can be installed on a phone's home screen like an app (PWA).

## Run it

```bash
python -m http.server 8080
```

Open http://localhost:8080.

"Use my location" needs HTTPS or localhost. To use it on your phone, host the folder on any HTTPS static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages), open it on the phone, then "Add to Home Screen".

## How it works

- **Map:** Leaflet + OpenStreetMap tiles.
- **Search:** OpenStreetMap Nominatim (free, no key).
- **Travel times:** OSRM `table` API on routing.openstreetmap.de (car / foot / bike) gives real road travel time between every pair of points.
- **Best order** (`optimizer.js`): exact solution (Held-Karp) for up to 13 stops; nearest-neighbour + 2-opt for more.
- **Route line:** OSRM `route` API with the stops in the best order.
- **Navigate:** "Open in Google Maps" opens turn-by-turn directions with the stops already in order.

If the routing server can't be reached, it falls back to straight-line distance.

## Limits of the free services

Nominatim and the public OSRM servers are for light use (about 1 request per second, no heavy traffic). For a real public launch, switch to a paid provider (Google Maps, Mapbox, or your own OSRM server) by changing the URLs at the top of `app.js`.
