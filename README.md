# One Step Daily — 1stepdaily.com

A friend-group Bible reading challenge: one chapter read aloud a day, Dec 4, 2026 – Apr 7, 2027 (Ruth → Matthew → Jonah → Mark → Luke → John → Acts).

Plain static site (HTML, CSS, vanilla JS), no build step. Vercel hosts it; Supabase stores members, check-ins, recordings, the verse of the day and gallery photos, and handles the owner login. Same stack as inandoutpilates.com.

See **SETUP-GUIDE.txt** for the step-by-step setup.

## Files

| Path | What |
| --- | --- |
| `index.html` | The whole site (one page) |
| `css/style.css` | Styling |
| `js/config.js` | Supabase URL + anon key, bucket, 7-day rule, challenge start date |
| `js/app.js` | Join, check-in, uploads, gallery, owner tools, 7-day cleanup |
| `supabase-setup.sql` | Tables (`osd_*`), access rules, storage bucket `osd-media`, moved-over data |
| `files/` | Reading-log PDFs |
| `img/` | Posters, Venmo QR |
| `legacy/` | Photos/recordings from the last week of the old Claude site |

## Access rules (Supabase RLS)

- Anyone can join, check in (±2 days of today), upload a recording to `recordings/`, and share a photo to `gallery/`.
- Public reads show only member name, note, plan and youth badge. Age, email and parent details are owner-only.
- Owners (emails in `osd_owners`) can post/edit verses, remove posts, and delete files.
