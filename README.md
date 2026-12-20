# ColdCall
### Nightly cold, fog and shelter alerts in Hindi, for outdoor workers on basic phones

Rickshaw drivers, night guards, street vendors and construction workers spend winter nights
outdoors in north India. Cold-wave and fog warnings exist, but they go out through apps, websites and
English news. Many of these workers have **basic keypad phones**, and the warnings never reach them.

**ColdCall** gets the warning to them as a **voice message in Hindi**. An NGO volunteer
registers a worker once, with their name, phone, area and job. Every evening the worker gets a
30-second bulletin for **their own area**:

> "नमस्ते Ramesh जी। ये कोल्डकॉल है, श्रीनगर लाल चौक के लिए आज रात की ख़बर। आज रात तापमान 1 डिग्री तक गिरेगा… ये भीषण ठंड है।
> सवारी के इंतज़ार में खुले में मत बैठिए… बंद कमरे में अंगीठी जलाकर कभी मत सोइए… जहाँ जगह है, वहाँ का सबसे
> नज़दीकी रैन बसेरा है लाल चौक रैन बसेरा, 0.2 किलोमीटर दूर। अभी 4 बिस्तर खाली हैं।"

Each bulletin covers:
- **Tonight's lowest temperature**, and the time it happens.
- **Fog**: when dense fog starts and ends, and how far you'll be able to see.
- **Advice for their job.** Rickshaw drivers hear about lights and reflectors, guards about layers
  on night duty, construction workers about not working at height in fog.
- **A warning about coal angithis and heaters in closed rooms**, which kill people every winter, and
  on severe nights, "call 112".
- **The nearest night shelter (rain basera) that has a free bed**, with distance and bed count.
  Shelter caretakers update the free-bed count from the dashboard.

Workers can **give a missed call** at any time to hear the bulletin again. It works on any phone,
with no app and no reading needed.

## Built on real data, with exact rules
- **Live forecast:** hourly temperature and visibility from [Open-Meteo](https://open-meteo.com) for each
  area, covering tonight (6 PM to 9 AM IST).
- **Fixed thresholds:** fog levels follow IMD's visibility bands (<500 m moderate, <200 m dense,
  <50 m very dense). Cold levels are ≤10 °C cold night, ≤7 °C very cold, ≤4 °C severe. The same
  forecast always produces the same message. It's tested, with no AI-generated text.
- **Shelter choice:** the nearest shelter with at least one free bed. If every nearby shelter is full,
  the message says so.

## Built on AWS

```
 NGO dashboard (S3 site) ──► API Gateway ──► Lambda (api) ──► DynamoDB (workers, shelters, delivery log)
                                                │ ├──► Open-Meteo (live forecast, cached 30 min per area)
                                                │ ├──► Amazon Polly (Hindi voice "Kajal", fallback "Aditi")
                                                │ └──► Amazon SNS (email copy to NGO or family)
 EventBridge (6 PM IST daily) ──► Lambda (nightly) ──► bulletin for every worker ──► SNS + log
```

| Service | Role |
|---|---|
| **AWS Lambda** (Node.js 24, arm64) | API, and the nightly broadcast |
| **Amazon EventBridge** | Runs the broadcast every evening at 6 PM IST |
| **Amazon Polly** | Speaks the bulletin in Hindi or Indian English. This is the voice workers hear. |
| **Amazon DynamoDB** | Workers, shelters and the delivery log (expires after 7 days) |
| **Amazon SNS** | Email copy of each bulletin for the NGO or family, filtered per address |
| **API Gateway + S3** | API and the NGO dashboard |
| **AWS SAM** | The whole stack is defined in `template.yaml` |

**On the phone line:** in production, the bulletin is played on an outbound call or a missed-call
line, through Amazon Connect or an Indian telecom partner (Indian regulations require DLT registration
for SMS and voice). The demo includes a **feature-phone simulator** that runs the exact same
missed-call flow against the real API.

## Run it locally (no AWS account needed)
```bash
cd coldcall
npm start     # http://localhost:3100. Live forecast; voice uses the browser's speech instead of Polly.
npm test      # 20 tests: forecast window, thresholds, Hindi messages, shelters, API flows
```

## Deploy to AWS
```powershell
winget install Amazon.AWSCLI
winget install Amazon.SAM-CLI
aws configure          # region ap-south-1 (Mumbai)
./deploy.ps1           # prints the dashboard URL
```
If your account blocks public S3 buckets, remove `WebBucket` and `WebBucketPolicy` from the
template, then host `web/` with **AWS Amplify Hosting → Deploy without Git**. Before uploading, set
`window.API_BASE` in `web/config.js` to the `ApiUrl` output.

## Honest limits (from our own code review)
- **Sample shelters:** the shelters are samples for the demo and are tagged "sample" in the UI. An NGO
  adds real ones, and caretakers keep the bed counts current.
- **No login:** the dashboard has no login yet. Production needs NGO volunteer sign-in (Cognito).
- **Email:** we'd move it to SES with direct recipients, and track delivery confirmation separately.
- **Registration:** it needs a conditional write so two volunteers can't register the same phone at the
  same moment.
- **Large broadcasts:** big NGOs need a queued, batched broadcast (SQS) rather than one Lambda run.
- **Fog timing:** two separate fog spells in one night are announced as one window.
- **Hosting:** production should use CloudFront in front of a private S3 bucket.

## AI tools used
As the WinterHacks rules ask, here are the AI coding tools used to build this project:
- **Claude Code** (Anthropic's Claude), used for the backend, AWS SAM template, tests, docs and
  deployment, working from my idea, decisions and review.
- **OpenAI Codex CLI**, used for the first version of the NGO dashboard frontend, two code reviews of
  the backend, and assembling the demo video.

The demo video's narration was generated with Google Translate text-to-speech.

## Credits
Forecast data: [Open-Meteo](https://open-meteo.com) (CC BY 4.0). 3D fog background:
[Vanta.js](https://github.com/tengbao/vanta) on [three.js](https://threejs.org), both MIT. Built
for WinterHacks 2026.
