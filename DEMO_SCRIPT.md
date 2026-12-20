# Demo video script (target 2:45)

**Before recording:** open the dashboard and turn the volume up. Register two workers ahead of time:
- Ramesh, rickshaw driver, **Srinagar · Lal Chowk** (tonight is really about 1 °C there, so the severe-cold warning is real)
- Sita, night guard, **Kashmere Gate**, Delhi

Record with the Windows Game Bar (Win+Alt+R) or OBS.

**0:00–0:25 — Who it's for**
> "This is Ramesh. He drives a rickshaw through winter nights. Cold-wave warnings go out on apps
> and English news, but Ramesh has a ₹1,200 keypad phone. The warning never reaches him.
> ColdCall is a Hindi voice bulletin that does."

**0:25–0:55 — An NGO volunteer registers him** (fill in the form, then click Preview bulletin)
> "A volunteer registers him once: name, number, area, job. Here's tonight's bulletin, from the
> live forecast for his exact area. It's 1 degree in Srinagar tonight, so it says severe cold.
> It gives advice for a rickshaw driver, warns about sleeping next to an angithi, and gives the
> nearest night shelter with free beds."

**0:55–1:35 — The phone** (the feature-phone simulator: press the green key)
> "Ramesh doesn't need an app or need to read. He gives a missed call…" (let the Hindi voice play for about 15 seconds)
> "…and hears it in Hindi. On AWS that voice is Amazon Polly."

**1:35–2:00 — Shelters are live**
Press − on the Lal Chowk shelter until it shows 0 beds, then preview Ramesh's bulletin again.
> "Shelter caretakers update free beds from their phone. When Lal Chowk fills up, the bulletin
> stops sending people there."

**2:00–2:35 — Where AWS fits** (README diagram, then the Lambda and EventBridge rule in the console)
> "Every evening at 6, an EventBridge rule runs a Lambda that builds a bulletin for every worker from
> the live forecast. Polly gives it a Hindi voice, DynamoDB keeps workers, shelters and the delivery
> log, and SNS emails a copy to the NGO. The rules are fixed IMD-style thresholds, not AI guesses,
> so the same forecast always gives the same message."

**2:35–2:45 — Close**
> "ColdCall. The cold-wave warning, for the people actually out in the cold."
