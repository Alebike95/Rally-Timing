# Rally Timing

Prototype PWA for experimental GPS timing of regularity/rally tests.

## Project status

Initial project scaffold. The application is intended for a controlled test on 10 December 2026. Results are indicative only: smartphone GPS is not a certified timing system and displaying tenths does not guarantee 0.1 s accuracy.

## Technology

- Static PWA hosted on GitHub Pages
- Supabase database and Realtime
- Smartphone browser geolocation while the app remains open in the foreground

## Important limitations

- Keep the browser open and the phone screen awake during the run.
- GPS accuracy, sampling frequency, device behavior and network delays vary.
- iOS may suspend browser activity; background timing is not supported.
- Do not use these results for official competition classification.

## Setup

1. Configure the Supabase project using `supabase/schema.sql` in the SQL Editor.
2. Copy `js/config.example.js` to `js/config.js` and insert the Supabase project URL and publishable key.
3. Enable GitHub Pages from Settings → Pages → Deploy from a branch → `main` → `/ (root)`.
4. Open the published HTTPS address on each phone and install it from the browser menu.

Never put a Supabase service-role/secret key in this repository. Only the publishable key belongs in browser code, and database access must be protected by Row Level Security.

## Next development steps

- Complete the admin workflow for event and timing-line configuration.
- Complete crew registration and GPS crossing detection.
- Add realtime public leaderboard.
- Test on at least one Android and one iPhone before the event.
