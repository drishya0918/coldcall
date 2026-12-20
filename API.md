# ColdCall — API contract

A nightly Hindi voice bulletin for outdoor workers (rickshaw drivers, guards, vendors,
construction workers) who use basic phones. An NGO volunteer registers a worker once, and every evening
the worker gets a ~30-second message built from the **live forecast for their own area**: tonight's
lowest temperature, fog and visibility with times, safety advice for their job, and the nearest night
shelter (rain basera) with free beds.

Base URL: `window.API_BASE` from `web/config.js` (`""` means same origin, used by the local server).
JSON in and out. Errors are returned as `{ "error": "message" }` with status 400, 404, 500 or 502 (502 = weather service down).

## Objects

**Area**: `{ "id": "kashmere-gate", "name": "Kashmere Gate", "nameHi": "कश्मीरी गेट", "lat": 28.667, "lon": 77.228 }`

**Shelter**: `{ "id": "s_ab12cd34", "name": "...", "nameHi": "...", "areaId": "kashmere-gate", "lat": 28.66, "lon": 77.23,
  "capacity": 60, "bedsFree": 12, "bedsUpdatedAt": "ISO", "demo": true }`
(`demo: true` = sample data for the hackathon demo, not a real shelter. Show a small "sample" tag.)

**Worker**: `{ "id": "w_ab12cd34", "name": "Ramesh", "phone": "9876543210", "areaId": "kashmere-gate",
  "occupation": "rickshaw" | "guard" | "vendor" | "construction" | "other", "lang": "hi" | "en",
  "contactEmail": "optional, NGO or family email that also gets the bulletin", "createdAt": "ISO" }`

**Bulletin** (what the worker hears):
```json
{
  "workerId": "w_ab12cd34",
  "generatedAt": "ISO",
  "area": { ...Area },
  "forecast": {
    "windowStart": "2026-12-20T18:00", "windowEnd": "2026-12-21T09:00",   // local IST, tonight 6 PM to 9 AM
    "minTempC": 5.2, "minTempAt": "2026-12-21T06:00",
    "minVisibilityM": 80, "minVisibilityAt": "2026-12-21T05:00",
    "fogStart": "2026-12-21T03:00", "fogEnd": "2026-12-21T08:00",          // hours with visibility < 200 m, or null
    "source": "Open-Meteo"
  },
  "cold": { "level": 0|1|2|3, "label": "Severe cold", "labelHi": "भीषण ठंड" },
  "fog":  { "level": 0|1|2|3, "label": "Dense fog",   "labelHi": "घना कोहरा" },
  "shelter": { ...Shelter, "distanceKm": 1.2 } | null,
  "text":   "English message",
  "textHi": "हिंदी संदेश",
  "message": "the text in the worker's language (= textHi or text)"
}
```
Cold levels: 0 none, 1 cold night (≤10 °C), 2 very cold (≤7 °C), 3 severe cold (≤4 °C).
Fog levels (IMD visibility bands): 0 none, 1 moderate (<500 m), 2 dense (<200 m), 3 very dense (<50 m).

**Delivery log entry**: `{ "at": "ISO", "workerId": "...", "workerName": "...", "channel": "email" | "voice-preview" | "ivr",
  "status": "sent" | "skipped" | "failed", "detail": "...", "message": "..." }`

## Endpoints

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/areas` | – | `Area[]` |
| GET | `/shelters` | – | `Shelter[]` |
| POST | `/shelters` | `{ name, nameHi?, areaId, capacity, bedsFree }` | 201 Shelter |
| POST | `/shelters/{id}/beds` | `{ bedsFree }`: caretaker updates free beds | Shelter |
| GET | `/workers` | – | `Worker[]` |
| POST | `/workers` | `{ name, phone, areaId, occupation, lang?, contactEmail? }` | 201 Worker |
| DELETE | `/workers/{id}` | – | `{ ok: true }` |
| GET | `/workers/{id}/bulletin` | – | Bulletin (live forecast) |
| POST | `/ivr/call` | `{ phone }`: simulates a worker giving a **missed call** from their phone | `{ registered: bool, bulletin?: Bulletin, message, messageHi }` (unregistered → a short Hindi message asking them to contact the NGO) |
| POST | `/speak` | `{ text, lang }` | `{ audioBase64, contentType }` from Amazon Polly. The local server returns 501, so fall back to browser `speechSynthesis` with `hi-IN` / `en-IN` |
| POST | `/broadcast` | – | `{ sent, skipped, failed, log: LogEntry[] }`: sends tonight's bulletin to everyone now (it also runs automatically every evening at 6 PM IST) |
| GET | `/log` | – | `LogEntry[]` newest first (max 100) |
