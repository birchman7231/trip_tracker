# Editing trip data

All trip content lives in `src/data/`. You never need to touch components.

| File | What |
|---|---|
| `trip.json` | travellers, stops (each with its hotel), days, transfers |
| `places.json` | places on the map: what, why, what to look for; `plan` or `idea` |
| `guide.json` | the stories (Lood tab): chapters about Vietnam and Cambodia |
| `timeline.json` | the history timeline (Lood → Ajajoon) |
| `prices.json` | price guide per country |
| `phrases.json` | phrasebook, numbers, fixed lines for the driver/lost cards |
| `banknotes.json` | banknote guide, look-alike warnings |
| `emergency.json` | emergency numbers, embassies, insurance, lost-card contact |

UI labels (buttons, headings) are in `src/i18n/ui.ts`.

**Check your edits:** `npm run validate` (fast) or `npm run build`. A mistake stops the
build with a list such as:

```
Trip data is invalid (2 problems):
  trip.json → stops.2.hotel.checkIn: expected YYYY-MM-DDTHH:MM (local trip time)
  places.json places.4 (hoian-an-bang): unknown stopId "hoi-an2"
```

Editing on github.com works too (pencil icon on a file → Commit). The GitHub Action
builds it; a red ✗ in the **Actions** tab means a data error. Click it to see which.

## Rules that apply everywhere

- **Language.** The site is Estonian only: write plain strings. (Older fields still
  accept `{ "et": "…", "en": "…" }`; only the Estonian text is shown.)
- **Placeholder flag.** Every invented entry has `"placeholder": true`. The orange
  "PLACEHOLDER DATA" banner shows while **any** remain, so delete the flag (or set it
  `false`) as you replace each entry with real data.
- **Ids** use lowercase letters, digits and dashes: `hoi-an`, `sr-angkor-wat`. Other
  entries refer to them, so rename carefully.
- **Dates** are `YYYY-MM-DD`; times `HH:MM` (24 h); date-times `YYYY-MM-DDTHH:MM`. All are
  **local trip time** (Vietnam and Cambodia are both UTC+7).
- **Coordinates** are decimal `lat`, `lng`. In Google Maps, right-click (long-press on a
  phone) a spot and tap the numbers to copy them, e.g. `15.8770, 108.3263`.
- **Phone numbers** with country code: `+84 235 3912 345`.

## trip.json

```jsonc
{
  "title": { "et": "Vietnam ja Kambodža", "en": "Vietnam & Cambodia" },
  "timezone": "Asia/Ho_Chi_Minh",          // leave as is
  "startDate": "2026-12-16",
  "endDate": "2027-01-08",
  "travellers": [
    { "id": "ema", "name": "Ema", "color": "#1D6A4F" }   // color = avatar colour
  ],
  "stops": [ /* see below */ ],
  "days": [ /* see below */ ],
  "transfers": [ /* see below */ ]
}
```

### Stops (in travel order; the map's route line follows this order)

```jsonc
{
  "id": "hoi-an",
  "name": "Hội An",                    // shown everywhere
  "nameLocal": "Hội An",               // local script (Khmer for Cambodia: "សៀមរាប")
  "country": "VN",                     // "VN" or "KH" — picks card language and Kit tab
  "lat": 15.8801, "lng": 108.3380,
  "bbox": [108.28, 15.85, 108.37, 15.93],   // [west, south, east, north] for "Save city for offline"
  "arrive": "2026-12-20",
  "depart": "2026-12-24",              // the night before depart is the last one here
  "blurb": "Laternalinn Thu Bồni jõe ääres.",            // one line, under the title
  "story": ["Esimene lõik…", "Teine lõik…"],              // "Taust" on the city page
  "chapters": ["mekong", "toit"],                          // related stories from guide.json
  "sideTrip": true,                                        // only for a trip that returns to the previous stop (Siem Reap)
  "bestTimes": [
    { "when": { "et": "enne 08:00", "en": "before 08:00" }, "what": { "et": "…", "en": "…" } }
  ],
  "hotel": {
    "name": "Little Hoi An Boutique",          // for you
    "nameLocal": "Khách sạn Little Hội An",    // for the driver — LOCAL SCRIPT, shown huge
    "address": "12 Phan Bội Châu, Hội An",
    "addressLocal": "12 Phan Bội Châu, Phường Minh An, Hội An",
    "phone": "+84 235 3912 345",
    "lat": 15.8790, "lng": 108.3300,           // exact entrance — the Beacon points here
    "checkIn": "2026-12-20T14:00",
    "checkOut": "2026-12-24T12:00",
    "hint": { "et": "Vanalinna serv", "en": "Edge of the old town" }   // optional, small line on the driver card
  }
}
```

Tips:
- **bbox:** take two corners in Google Maps around the area you'll walk. Bigger means
  more to download (the city page shows the estimate). Keep it to the town.
- **Khmer addresses:** ask the hotel to send its name and address in Khmer (most
  will). Paste them as they are.

A **side trip** (`"sideTrip": true`) may overlap the previous stop's dates: on those
nights the side trip's hotel counts as "tonight", and the map route returns to the base.

### Days (one per date, from `startDate` to `endDate`)

```jsonc
{
  "date": "2026-12-21",
  "stopId": "hoi-an",                  // where you are that day — leave out on flying days
  "title": { "et": "Vanalinn jalgsi", "en": "Old town on foot" },
  "note": { "et": "Rätsepa juurest läbi.", "en": "Drop by the tailor." },   // optional
  "items": [
    { "time": "07:00", "placeId": "hoian-chua-cau" },          // a place from places.json
    { "time": "19:30", "text": { "et": "Õhtusöök", "en": "Dinner" } }   // or free text
  ]
}
```
Items with a time show on Today and get struck through once that time has passed.

### Transfers

```jsonc
{
  "id": "hoi-an-saigon",
  "date": "2026-12-24", "time": "09:15",
  "mode": "car",                        // flight | car | bus | train | boat
  "fromStopId": "hoi-an", "toStopId": "saigon",   // leave one out for home (Estonia)
  "detail": { "et": "→ Đà Nẵngi lennujaam, VN 123", "en": "→ Đà Nẵng airport, VN 123" }
}
```

## places.json

Every pin on the map. The map sheet shows all of it; the city page shows it in a fold-out card.

```jsonc
{ "places": [
  {
    "id": "ct-cai-rang",
    "stopId": "can-tho",
    "name": "Cái Răngi ujuvturg",
    "nameLocal": "Chợ nổi Cái Răng",                 // optional
    "kind": "plan",                                    // "plan" (red circle) or "idea" (green diamond)
    "themes": ["eluolu", "toit"],                      // ajalugu, usk, toit, loodus, käsitöö, eluolu, rand, õhtu
    "lat": 10.0076, "lng": 105.7468,
    "summary": "Delta suurim ujuvturg.",               // one line
    "story": ["Mis see on ja miks…", "Teine lõik…"],   // paragraphs: the what and the why
    "look": "Väikesed paadid, mis müüvad kohvi…",      // optional: what to notice there
    "tip": "Telli paadist hủ tiếu.",                   // optional
    "bestTime": "06:00–08:00",
    "approx": true                                     // optional: coordinates are a guess
  }
]}
```

Ideas for Hồ Tràm that the young ones suggest can go straight into the **Soovid** tab
(shared pins, no file editing). Good ones can later be copied here as `"kind": "idea"`.

## guide.json (Lood)

```jsonc
{ "chapters": [
  {
    "id": "mekong",
    "country": "VN",                                   // "VN", "KH" or "both"
    "title": "Mekong: üheksa draakoni jõgi",
    "lead": "Üks lause, mis tekitab huvi.",
    "sections": [
      { "text": ["Lõik…", "Lõik…"] },
      { "heading": "Kelle maa see on?", "text": ["Lõik…"] }
    ],
    "placeIds": ["ct-cai-rang", "mk-an-binh"]          // "Seotud kohad" at the end
  }
]}
```
Chapters appear in the order of the file. A stop's `chapters` decide which one Today shows
as "Tänane lugu" (one per day, in turn).

## timeline.json (Ajajoon)

```jsonc
{
  "eras": [ { "from": 802, "to": 1431, "title": "Angkori kuldaeg" } ],
  "events": [
    {
      "id": "angkor-wat",
      "year": 1113,                     // for sorting; negative = BC
      "label": "1113–1150",             // optional, shown instead of the year
      "country": "KH",                  // "VN", "KH" or "both" (filter + marker)
      "title": "Angkor Wat",
      "text": "Kaks-kolm lauset.",
      "placeIds": ["sr-angkor-wat"],    // links to the map; the place sheet links back
      "chapterId": "angkor-wat"         // optional link to a story
    }
  ]
}
```

## prices.json

```jsonc
{ "countries": [
  { "country": "VN",
    "footnote": { "et": "k = tuhat đồngi.", "en": "k = thousand đồng." },
    "categories": [
      { "id": "food", "name": { "et": "Söök ja jook", "en": "Food & drink" },
        "items": [
          { "item": "Bánh mì", "detail": { "et": "Täidetud baguette", "en": "Filled baguette" },
            "fair": "25–35k", "asking": "40–60k" }
        ] }
    ] }
]}
```
`fair` is shown big and `asking` small. Both are free text, so write `$2–3` or `20k`.

## phrases.json

```jsonc
{
  "phrases": [
    { "id": "thanks", "meaning": { "et": "Aitäh", "en": "Thank you" },
      "vi": { "text": "Cảm ơn", "say": { "et": "kamm õn", "en": "gahm uhn" } },
      "km": { "text": "អរគុណ", "say": { "et": "or-kun", "en": "aw-kun" } } }
  ],
  "numbers": [ { "n": 1, "vi": { "text": "một", "say": "moht" }, "km": { "text": "មួយ", "say": "muoy" } } ],
  "cards": { "vi": { "takeMeTo": "Vui lòng đưa tôi đến:", … }, "km": { … } }
}
```
`say` is the pronunciation hint, and can differ per UI language. `cards` holds the fixed
local-language lines on the driver and lost cards. Have a native speaker check them.

## banknotes.json

```jsonc
{ "countries": [
  { "country": "VN", "currency": "VND", "symbol": "₫",
    "notes": [
      { "id": "vnd-500000", "value": 500000, "label": "500.000",
        "color": "#3AA6C9",                       // swatch until you add a photo
        "colorName": { "et": "Türkiis", "en": "Turquoise" },
        "approx": "≈ €17",
        "image": "/banknotes/vnd-500000.webp" }   // optional
    ],
    "lookalikes": [
      { "ids": ["vnd-500000", "vnd-20000"],
        "warning": { "et": "Mõlemad sinised…", "en": "Both blue…" } }
    ] }
]}
```
**Photos:** put them in `public/banknotes/` (WebP or JPG, about 600 px wide, under 100 KB
each). They're stored on the phone for offline use. Notes listed in `lookalikes` get an
orange border.

## emergency.json

```jsonc
{
  "countries": [ { "country": "VN", "numbers": [ { "label": { "et": "Politsei", "en": "Police" }, "number": "113" } ] } ],
  "embassies": [ { "name": "…", "country": "VN", "address": "…", "phone": "+84 …", "email": "…", "note": "…" } ],
  "insurance": { "provider": "…", "policy": "…", "phone": "+372 …", "note": "…" },
  "lostContact": { "name": "Isa", "phone": "+372 5xx xxxx" }   // the number the Lost card asks strangers to call
}
```
Hotel phone numbers come from `trip.json` automatically.

## Testing dates

Add `?now=` to any address to pretend it's another moment (trip time):
`/?now=2026-12-21T19:00`, `/?now=2027-02-01`, `/plan/?now=2026-12-30`.
