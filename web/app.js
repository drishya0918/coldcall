"use strict";

const $ = (id) => document.getElementById(id);
const occupations = Object.fromEntries(
  Array.from(document.querySelectorAll('[name="occupation"] option'), (option) => [option.value, option.textContent])
);
const areas = new Map();
let workers = [];
let selected;
let lastCall;
let audio;
let playback = 0;
let callAttempt = 0;
let scroll;

async function api(path, method = "GET", body) {
  const response = await fetch(window.API_BASE + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || `Request failed (${response.status}).`);
  if (result === null) throw new Error("The server returned an invalid response.");
  return result;
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function status(id, message = "", error = false) {
  $(id).textContent = message;
  $(id).classList.toggle("error", error);
}

async function run(controls, statusId, task) {
  const enabled = controls.filter((control) => !control.disabled);
  enabled.forEach((control) => { control.disabled = true; });
  status(statusId);
  try {
    await task();
  } catch (error) {
    status(statusId, error.message, true);
  } finally {
    enabled.forEach((control) => { control.disabled = false; });
  }
}

function action(label, handler, accessibleLabel) {
  const button = element("button", label);
  button.type = "button";
  if (accessibleLabel) button.setAttribute("aria-label", accessibleLabel);
  button.addEventListener("click", handler);
  return button;
}

function areaName(id) {
  const area = areas.get(id);
  return area ? [area.name, area.nameHi].filter(Boolean).join(" · ") : id;
}

async function loadAreas() {
  for (const area of await api("/areas")) areas.set(area.id, area);
  for (const select of document.querySelectorAll("[data-areas]")) {
    select.replaceChildren(...Array.from(areas.keys(), (id) => new Option(areaName(id), id)));
    if (areas.has("kashmere-gate")) select.value = "kashmere-gate";
    if (!areas.size) select.append(new Option("No areas available", ""));
  }
}

async function loadWorkers() {
  workers = await api("/workers");
  $("workers").replaceChildren(...workers.map((worker) => {
    const row = element("div", null, "row");
    const actions = element("div", null, "actions");
    const path = "/workers/" + encodeURIComponent(worker.id);
    const preview = action("Preview bulletin", () => run(
      Array.from(document.querySelectorAll("#workers button")), "bulletin-status", async () => {
        showBulletin(await api(path + "/bulletin"), worker);
        if (matchMedia("(max-width: 760px)").matches) $("bulletin-title").scrollIntoView();
      }
    ), `Preview bulletin for ${worker.name}`);
    const remove = action("Remove", () => run([preview, remove], "worker-status", async () => {
      await api(path, "DELETE");
      if (selected?.bulletin.workerId === worker.id) {
        selected = null;
        $("bulletin").textContent = "Select a worker to preview their bulletin.";
        $("play").disabled = true;
      }
      await loadWorkers();
      status("worker-status", `${worker.name} removed.`);
    }), `Remove ${worker.name}`);
    actions.append(preview, remove);
    row.append(element("strong", worker.name), element("div",
      [worker.phone, areaName(worker.areaId), occupations[worker.occupation]].join(" · "), "meta"), actions);
    return row;
  }));
  if (!workers.length) $("workers").textContent = "No workers registered yet.";
}

function age(timestamp) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(timestamp)) / 60000));
  if (!Number.isFinite(minutes)) return "Update time unavailable";
  if (minutes < 1) return "Updated just now";
  if (minutes < 60) return `Updated ${minutes} min ago`;
  if (minutes < 1440) return `Updated ${Math.floor(minutes / 60)} hr ago`;
  return `Updated ${Math.floor(minutes / 1440)} d ago`;
}

// ---- Motion: feedback and state changes only. Content is visible by default if scripts fail. ----
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const calm = () => Boolean(reducedMotion?.matches);
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

/** Briefly tint an element so a changed value is noticed (colour only: kept under reduced motion). */
function flash(node) {
  node?.animate([{ backgroundColor: "rgba(143, 208, 255, .26)" }, { backgroundColor: "rgba(143, 208, 255, 0)" }],
    { duration: 1400, easing: "ease-out" });
}

/** Count a temperature down from a warmer value to the forecast low: the night getting colder. */
function countDown(node, target, suffix) {
  if (!node || !Number.isFinite(target) || calm()) return;
  const from = target + 12;
  const started = performance.now();
  const duration = 750;
  const tick = (now) => {
    const t = Math.min(1, (now - started) / duration);
    const eased = 1 - Math.pow(1 - t, 4);
    node.textContent = `${(from + (target - from) * eased).toFixed(1)}${suffix}`;
    if (t < 1) requestAnimationFrame(tick);
    else node.textContent = `${target}${suffix}`;
  };
  requestAnimationFrame(tick);
}

function beds(shelter) {
  return `${shelter.bedsFree} / ${shelter.capacity} beds free`;
}

const knownBeds = new Map();
async function loadShelters() {
  const shelters = await api("/shelters");
  const changed = [];
  $("shelters").replaceChildren(...shelters.map((shelter) => {
    const row = element("div", null, "row");
    if (knownBeds.has(shelter.id) && knownBeds.get(shelter.id) !== shelter.bedsFree) changed.push(row);
    knownBeds.set(shelter.id, shelter.bedsFree);
    row.append(element("strong", shelter.name));
    if (shelter.demo) row.append(" ", element("small", "sample", "chip"));
    row.append(element("div", [areaName(shelter.areaId), beds(shelter), age(shelter.bedsUpdatedAt)].join(" · "), "meta"));
    const actions = element("div", null, "actions");
    const update = (delta) => run(Array.from(document.querySelectorAll("#shelters button, #shelter-form button")), "shelter-status", async () => {
      await api(`/shelters/${encodeURIComponent(shelter.id)}/beds`, "POST", { bedsFree: shelter.bedsFree + delta });
      await loadShelters();
    });
    const minus = action("−", () => update(-1), `Remove a free bed at ${shelter.name}`);
    const plus = action("+", () => update(1), `Add a free bed at ${shelter.name}`);
    minus.disabled = shelter.bedsFree <= 0;
    plus.disabled = shelter.bedsFree >= shelter.capacity;
    actions.append(minus, plus);
    row.append(actions);
    return row;
  }));
  if (!shelters.length) $("shelters").textContent = "No shelters listed.";
  changed.forEach(flash);
}

const logTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
});

let logRequest = 0;
let seenLog = null;
async function loadLog() {
  const request = ++logRequest;
  try {
    const log = await api("/log");
    if (request !== logRequest) return;
    const fresh = [];
    $("log").replaceChildren(...log.map((entry) => {
      const row = element("div", null, "row");
      if (seenLog && !seenLog.has(entry.id)) fresh.push(row);
      const timestamp = new Date(entry.at);
      row.append(element("strong", entry.workerName || "Unknown worker"), element("div",
        [Number.isNaN(+timestamp) ? entry.at : logTime.format(timestamp) + " IST", entry.channel, entry.status].join(" · "), "meta"));
      const message = entry.message || entry.detail || "";
      const characters = Array.from(message);
      row.append(element("div", characters.length > 125 ? characters.slice(0, 125).join("") + "…" : message));
      return row;
    }));
    if (!log.length) $("log").textContent = "No deliveries recorded yet.";
    seenLog = new Set(log.map((entry) => entry.id));
    fresh.forEach(flash);
    status("log-status");
  } catch (error) {
    if (request === logRequest) {
      if (!$("log").children.length) $("log").textContent = "";
      status("log-status", error.message, true);
    }
  }
}

function bindForm(id, statusId, submit, extraControls = () => []) {
  const form = $(id);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    run([...form.elements, ...extraControls()], statusId, () => submit(data, form));
  });
}

bindForm("worker-form", "worker-status", async (data) => {
  data.name = data.name.trim();
  if (!data.name) throw new Error("Enter the worker’s name.");
  if (!data.contactEmail) delete data.contactEmail;
  const worker = await api("/workers", "POST", data);
  await loadWorkers();
  status("worker-status", `${worker.name} registered. Select Preview bulletin to see tonight’s forecast.`);
});

bindForm("shelter-form", "shelter-status", async (data, form) => {
  data.name = data.name.trim();
  data.capacity = Number(data.capacity);
  data.bedsFree = Number(data.bedsFree);
  if (!data.name) throw new Error("Enter the shelter name.");
  if (data.bedsFree > data.capacity) throw new Error("Free beds cannot exceed capacity.");
  await api("/shelters", "POST", data);
  form.reset();
  await loadShelters();
  status("shelter-status", "Shelter added.");
}, () => Array.from(document.querySelectorAll("#shelters button")));

$("broadcast").addEventListener("click", () => run([$("broadcast")], "broadcast-status", async () => {
  const result = await api("/broadcast", "POST");
  status("broadcast-status", `${result.sent} sent · ${result.skipped} skipped · ${result.failed} failed`);
  await loadLog();
}));

function hour(time) {
  // Forecast times are local IST wall times from the API.
  const match = time?.match(/T(\d\d):(\d\d)/);
  if (!match) return "—";
  const value = Number(match[1]);
  return `${value % 12 || 12}${match[2] === "00" ? "" : ":" + match[2]} ${value < 12 ? "AM" : "PM"}`;
}

function metric(label, value, time) {
  const node = element("div", label, "metric");
  node.append(element("strong", value), element("small", hour(time) + " IST"));
  return node;
}

function showBulletin(bulletin, worker) {
  selected = { bulletin, lang: worker?.lang || (bulletin.message === bulletin.textHi ? "hi" : "en") };
  const { forecast, shelter } = bulletin;
  const chips = element("div", null, "chips");
  for (const hazard of [bulletin.cold, bulletin.fog]) {
    const chip = element("span", hazard.label, `chip level-${hazard.level}`);
    if (hazard.level >= 3) chip.classList.add("alarm");
    chips.append(chip);
  }
  const metrics = element("div", null, "metrics");
  metrics.append(
    metric("Lowest temperature", `${forecast.minTempC} °C`, forecast.minTempAt),
    forecast.minVisibilityM === null
      ? metric("Lowest visibility", "Unavailable", null)
      : metric("Lowest visibility", `${forecast.minVisibilityM} m`, forecast.minVisibilityAt)
  );
  const hindi = element("p", bulletin.textHi, "message-hi");
  hindi.lang = "hi";
  $("bulletin").replaceChildren(
    element("div", [worker?.name, bulletin.area.name].filter(Boolean).join(" · "), "meta"),
    chips, metrics,
    element("p", forecast.fogStart && forecast.fogEnd
      ? `Dense fog window: ${hour(forecast.fogStart)}–${hour(forecast.fogEnd)} IST`
      : "No dense fog window in tonight’s forecast."),
    element("p", shelter
      ? `Nearest shelter: ${shelter.name} · ${shelter.distanceKm} km · ${beds(shelter)}${shelter.demo ? " · sample" : ""}`
      : "No nearby shelter listed."),
    hindi, element("p", bulletin.text, "meta")
  );
  $("play").disabled = false;
  // A new bulletin comes into focus: blur clears as it settles (opacity only under reduced motion).
  $("bulletin").animate(calm()
    ? [{ opacity: 0.4 }, { opacity: 1 }]
    : [{ opacity: 0.35, filter: "blur(6px)", transform: "translateY(8px)" }, { opacity: 1, filter: "blur(0)", transform: "none" }],
  { duration: calm() ? 200 : 520, easing: EASE_OUT });
  countDown(metrics.querySelector("strong"), forecast.minTempC, " °C");
}

// Warm, gentle Indian women's voices, best first (Edge/Windows natural voices, then Windows, Google, Apple).
const GENTLE_VOICES = {
  hi: ["swara", "kalpana", "google हिन्दी", "lekha", "hi-in-female"],
  en: ["neerja", "heera", "veena", "google english (india)", "en-in-female"],
};
const MALE_VOICES = /hemant|madhur|prabhat|rishi|ravi|arjun|male/i;
function gentleVoice(lang) {
  const voices = window.speechSynthesis?.getVoices() || [];
  const code = lang === "hi" ? "hi-in" : "en-in";
  const local = voices.filter((voice) => voice.lang.toLowerCase().replace("_", "-") === code);
  for (const name of GENTLE_VOICES[lang] || []) {
    const match = local.find((voice) => voice.name.toLowerCase().includes(name))
      || voices.find((voice) => voice.name.toLowerCase().includes(name));
    if (match) return match;
  }
  return local.find((voice) => !MALE_VOICES.test(voice.name)) || local[0] || null;
}
// Some browsers load their voice list late; asking once warms it up.
window.speechSynthesis?.getVoices();

function stopVoice() {
  playback += 1;
  if (audio) audio.pause();
  audio = null;
  window.speechSynthesis?.cancel();
  scroll?.cancel();
}

async function speak(message, lang, hooks = {}) {
  stopVoice();
  const token = playback;
  const current = () => token === playback;
  const finish = () => { if (current()) hooks.end?.(); };
  const report = () => {
    if (current()) {
      hooks.error?.("Voice playback is unavailable on this device.");
      finish();
    }
  };
  try {
    const result = await api("/speak", "POST", { text: message, lang });
    if (!current()) return;
    if (!result.audioBase64 || !result.contentType) throw new Error("Missing audio");
    audio = new Audio(`data:${result.contentType};base64,${result.audioBase64}`);
    audio.onended = finish;

    await audio.play();
    if (current()) {
      audio.onerror = () => {
        if (current()) browserVoice();
      };
      hooks.start?.(audio.duration);
    }
    return;
  } catch {
    if (!current()) return;
    if (audio) {
      audio.onerror = null;
      audio.pause();
      audio = null;
    }
  }
  browserVoice();

  function browserVoice() {
    scroll?.cancel();
    try {
      const speech = window.speechSynthesis;
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.lang = lang === "hi" ? "hi-IN" : "en-IN";
      utterance.voice = gentleVoice(lang);
      utterance.rate = 0.88;  // unhurried, like someone talking to you kindly
      utterance.pitch = 1.04;
      utterance.onstart = () => { if (current()) hooks.start?.(); };
      utterance.onend = finish;
      utterance.onerror = report;
      speech.speak(utterance);
    } catch {
      report();
    }
  }
}

$("play").addEventListener("click", () => run([$("play")], "bulletin-status", async () => {
  const { bulletin, lang } = selected;
  if (lastCall) $("lcd-status").textContent = "Press 1 to replay";
  await speak(bulletin.message, lang, {
    error: (message) => status("bulletin-status", message, true)
  });
}));

const dial = $("dial");
const lcd = $("lcd-status");
const lcdMessage = $("lcd-message");
const call = $("call");
const keypad = $("keypad");

const phoneBody = document.querySelector(".phone");
const lcdPanel = document.querySelector(".lcd");
function ring() {
  clearTimeout(dimTimer);
  phoneBody.classList.remove("ringing");
  void phoneBody.offsetWidth; // restart the keyframes on a repeat call
  phoneBody.classList.add("ringing");
  lcdPanel.classList.add("lit");
  litAt = performance.now();
}
let litAt = 0, dimTimer = 0;
/** Backlight stays on at least 2.5 s so a very short message never just flickers; the End key dims at once. */
function hangUp(now = false) {
  clearTimeout(dimTimer);
  const wait = now ? 0 : Math.max(0, 2500 - (performance.now() - litAt));
  dimTimer = setTimeout(() => lcdPanel.classList.remove("lit"), wait);
}
phoneBody.addEventListener("animationend", () => phoneBody.classList.remove("ringing"));

function playCall() {
  ring();
  lcd.textContent = "Incoming call · ColdCall";
  lcdMessage.textContent = lastCall.message;
  lcdMessage.lang = lastCall.lang;
  return speak(lastCall.message, lastCall.lang, {
    start: (duration) => {
      const overflow = lcdMessage.offsetHeight - lcdMessage.parentElement.clientHeight;
      if (overflow > 0) {
        const seconds = Number.isFinite(duration) ? duration : Math.max(4, lastCall.message.split(/\s+/).length / 2.5);
        scroll = lcdMessage.animate(
          [{ transform: "translateY(0)", offset: 0 }, { transform: "translateY(0)", offset: .08 },
            { transform: `translateY(-${overflow}px)`, offset: .94 }, { transform: `translateY(-${overflow}px)` }],
          { duration: seconds * 1000, fill: "forwards" }
        );
      }
    },
    end: () => { lcd.textContent = "Press 1 to replay"; hangUp(); },
    error: (message) => status("phone-status", message, true)
  });
}

dial.addEventListener("input", () => {
  dial.value = dial.value.replace(/[^0-9]/g, "");
  lastCall = null;
  lcdMessage.textContent = "";
  lcd.textContent = "Ready to call";
  stopVoice();
});

for (const key of "123456789*0#") {
  keypad.append(action(key, () => {
    if (key === "1" && lastCall) {
      run([call, ...keypad.children], "phone-status", playCall);
      return;
    }
    if (!/^\d$/.test(key)) return;
    if (dial.value.length === 10) dial.value = "";
    dial.value += key;
    dial.dispatchEvent(new Event("input"));
  }));
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
call.addEventListener("click", () => run([call, dial, ...keypad.children], "phone-status", async () => {
  const phone = dial.value;
  if (!/^\d{10}$/.test(phone)) throw new Error("Enter a 10-digit worker phone number.");
  const attempt = ++callAttempt;
  stopVoice();
  lastCall = null;
  lcdMessage.textContent = "";
  lcd.textContent = "Calling 1800-COLDCALL...";
  await pause(650);
  if (attempt !== callAttempt) return;
  lcd.textContent = "Missed call ✓";
  try {
    const [result] = await Promise.all([api("/ivr/call", "POST", { phone }), pause(600)]);
    if (attempt !== callAttempt) return;
    const worker = workers.find((entry) => entry.phone === phone);
    if (result.bulletin) showBulletin(result.bulletin, worker);
    lastCall = result.registered && result.bulletin
      ? { message: result.bulletin.message, lang: worker?.lang || (result.bulletin.message === result.bulletin.text ? "en" : "hi") }
      : { message: result.messageHi, lang: "hi" };
    void loadLog();
    await playCall();
  } catch (error) {
    if (attempt !== callAttempt) return;
    lcd.textContent = "Call failed";
    throw error;
  }
}));

$("end").addEventListener("click", () => {
  callAttempt += 1;
  stopVoice();
  hangUp(true);
  lcd.textContent = lastCall ? "Call ended · Press 1 to replay" : "Call ended";
  lcdMessage.textContent = "";
});

async function start() {
  const ready = loadAreas().catch((error) => {
    for (const select of document.querySelectorAll("[data-areas]")) {
      select.replaceChildren(new Option("Areas unavailable", ""));
    }
    status("worker-status", `Could not load areas. ${error.message}`, true);
    status("shelter-status", `Could not load areas. ${error.message}`, true);
  });
  for (const [id, load] of [["workers", loadWorkers], ["shelters", loadShelters]]) {
    void ready.then(load).catch((error) => {
      $(id).replaceChildren(element("p", `Could not load ${id}. ${error.message}`, "error"));
    });
  }
  void loadLog();
  setInterval(loadLog, 15000);
}

void start();
