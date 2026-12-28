// Scale for detailing bottles: reads the NFC tag under the bottle, weighs it and sends the weight to the panel.
// ESP32 (38-pin NodeMCU), two HX711 with load cells of 10 kg and 1 kg, PN532 over serial, OLED over I2C. Wiring and calibration: ../instrukcja.html
#include <DNSServer.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <Preferences.h>
#include <Update.h>
#include <WebServer.h>
#include <WiFi.h>
#include <Wire.h>
#include <U8g2lib.h>
#include <esp_ota_ops.h>
#include "logic.h"
#include "pn532.h"
#include "screen.h"

const int VERSION = 1; // One more for every release, see release.sh
const char SERVER[] = "https://piotr-ostrowski-autodetailing.de/api/scale", PROGRAM[] = "https://piotr-ostrowski-autodetailing.de/panel/waga.bin";
const char SETUP_NAME[] = "Waga", SETUP_PASSWORD[] = "wagawaga"; // Only reachable while somebody holds the button for 5 seconds
const int BIG_DT = 32, BIG_SCK = 33, SMALL_DT = 25, SMALL_SCK = 26, NFC_FROM = 16, NFC_TO = 17, BUZZER = 27, BUTTON = 13, SDA_PIN = 21, SCL_PIN = 22, LIGHT = 4;

extern const uint8_t certsStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t certsEnd[] asm("_binary_x509_crt_bundle_end");

Preferences store;
Plate big(BIG), small(SMALL);
Weigher weigher(big, small);
Mixer mixer;
Pn532 nfc(Serial2);
bool nfcWorks = false;
String wifiName, wifiPassword, code;

/* Light: a stick of 8 WS2812 LEDs. Everything works without it, too. */
enum Color : uint32_t { DARK = 0, GREEN = 0x003C00, YELLOW = 0x3C2000, RED = 0x460000, BLUE = 0x000A32 }; // RRGGBB, far from full power, which would dazzle and load the USB supply
struct { Color now = DARK, next = DARK; uint32_t until = 0, nextMs = 0; bool ready = false; } lamp;
void shine(Color c) {
  if (!lamp.ready || c == lamp.now) return;
  lamp.now = c;
  static rmt_data_t bits[8 * 24];
  const uint32_t grb = (c & 0xFF00) << 8 | (c & 0xFF0000) >> 8 | (c & 0xFF);
  for (int i = 0; i < 8 * 24; i++) {
    const bool one = grb >> (23 - i % 24) & 1; // 0.1 us per tick: 0.8 + 0.4 us is a one, 0.4 + 0.8 us a zero
    bits[i].level0 = 1; bits[i].duration0 = one ? 8 : 4;
    bits[i].level1 = 0; bits[i].duration1 = one ? 4 : 8;
  }
  rmtWrite(LIGHT, bits, 8 * 24, 20);
}
// A color for some time, and perhaps a second one after it
void light(Color c, uint32_t ms, Color next = DARK, uint32_t nextMs = 0) { shine(c); lamp.until = millis() + ms; lamp.next = next; lamp.nextMs = nextMs; }
void updateLight() {
  if (lamp.now == DARK || (int32_t)(millis() - lamp.until) < 0) return;
  light(lamp.next, lamp.nextMs);
}

/* Sounds, and the color that goes with them */
void note(int hertz, int ms) { tone(BUZZER, hertz); delay(ms); noTone(BUZZER); delay(50); }
void soundTag() { light(BLUE, 4000); note(2000, 60); }
void soundSaved() { light(GREEN, 4000); note(2000, 100); note(2700, 180); }
void soundStored() { light(BLUE, 4000); note(2000, 700); }                                  // No internet, sent later
void soundUnknown() { light(YELLOW, 8000); for (int i = 0; i < 3; i++) note(2700, 90); }      // Tag without a bottle: assign it in the panel
void soundSmall() { light(YELLOW, 3000); note(2700, 120); note(2000, 120); note(2700, 120); note(2000, 120); } // Put it on the small plate
void soundError() { light(RED, 6000); note(500, 600); }

/* Display. Everything works without it, too. */
U8G2_SH1106_128X64_NONAME_F_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE);
Drawing drawing(oled.getU8g2());
bool hasScreen = false, screenOn = false;
bool finished = false; // What stands on the scale is done and only has to be taken away
uint32_t messageUntil = 0, lastUse = 0;
struct { uint32_t ms = 0; String title, a, b; } following; // A second message, right after the first
String shown; // What the display shows now. Sending the same picture again would only cost time
void startScreen() {
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.beginTransmission(0x3C);
  hasScreen = !Wire.endTransmission();
  if (!hasScreen) return;
  oled.setBusClock(400000);
  oled.begin();
  screenOn = true;
}
void sendPicture(const String &what) {
  shown = what;
  oled.sendBuffer();
  if (!screenOn) { oled.setPowerSave(0); screenOn = true; }
}
void say(uint32_t ms, const char *title, const char *a = "", const char *b = "") {
  messageUntil = lastUse = millis();
  messageUntil += ms;
  following.ms = 0;
  if (!hasScreen) return;
  drawing.lines(title, a, b);
  sendPicture("");
}
void thenSay(uint32_t ms, const String &title, const String &a, const String &b = "") { following.ms = ms; following.title = title; following.a = a; following.b = b; }
void showNow() {
  static uint32_t next = 0;
  static bool wasLoaded[2] = {};
  const uint32_t now = millis();
  if (!hasScreen || (int32_t)(now - next) < 0) return;
  next = now + 250;
  const bool loaded[2] = { big.loaded(), small.loaded() };
  // A new bottle is more important than the last message
  for (int i = 0; i < 2; i++) { if (loaded[i] && !wasLoaded[i]) { messageUntil = now; following.ms = 0; finished = false; } wasLoaded[i] = loaded[i]; }
  if ((int32_t)(messageUntil - now) > 0) return;
  if (following.ms) { const auto f = following; return say(f.ms, f.title.c_str(), f.a.c_str(), f.b.c_str()); }
  if (mixer.active) {
    lastUse = now;
    if (!mixer.standing()) { if (shown != "back") { drawing.lines("Rozcieńczanie", "Postaw butelkę", "z powrotem"); sendPicture("back"); } return; }
    const float left = mixer.left();
    const char *text = left <= 0 ? "Stop" : mixer.water ? "Dolej wodę" : "Dolej koncentrat";
    const String what = String(left, mixer.fine() ? 1 : 0) + text;
    if (what == shown) return;
    drawing.weight(fmaxf(left, 0), mixer.fine(), text);
    return sendPicture(what);
  }
  if (loaded[0] || loaded[1]) {
    const bool fine = loaded[1];
    const float g = (fine ? small : big).grams();
    const char *text = finished ? "Zdejmij z wagi" : weigher.tag[0] ? "Ważę" : "Szukam naklejki";
    const String what = String(g, fine ? 1 : 0) + text;
    lastUse = now;
    if (what == shown) return;
    drawing.weight(g, fine, text);
    return sendPicture(what);
  }
  finished = false;
  // OLEDs wear out where they glow, so an unused one goes dark
  if (now - lastUse > 60000) { if (screenOn) { oled.setPowerSave(1); screenOn = false; shown = ""; } return; }
  const bool online = WiFi.status() == WL_CONNECTED;
  const String what = online ? "ready" : "offline";
  if (what == shown) return;
  if (online) drawing.lines("Gotowa", "Postaw butelkę", "w kółku"); else drawing.lines("Gotowa", "Brak internetu,", "wyślę później");
  sendPicture(what);
}

/* Load cells */
bool readCell(int dt, int sck, int32_t &raw) {
  static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
  if (digitalRead(dt)) return false;
  uint32_t bits = 0;
  portENTER_CRITICAL(&lock); // A long high level on SCK would switch the HX711 off
  for (int i = 0; i < 25; i++) { // 24 bits, and one pulse for channel A with gain 128
    digitalWrite(sck, HIGH); delayMicroseconds(1);
    if (i < 24) bits = bits << 1 | digitalRead(dt);
    digitalWrite(sck, LOW); delayMicroseconds(1);
  }
  portEXIT_CRITICAL(&lock);
  raw = (int32_t)(bits << 8) >> 8;
  return raw != 8388607 && raw != -8388608;
}
void readCells() {
  int32_t raw;
  if (readCell(BIG_DT, BIG_SCK, raw)) big.add(raw);
  if (readCell(SMALL_DT, SMALL_SCK, raw)) small.add(raw);
}

/* Weights on their way to the server. Lost ones do no harm: the next weighing of the bottle contains their consumption. */
struct Weight { char id[37]; char tag[32]; float grams; bool onSmall, old; uint32_t at; uint32_t clock; }; // at: millis(), clock: seconds since 1970 or 0, old: from before the power was off
const int MOST = 50;
Weight waiting[MOST];
int waitingCount = 0;
uint32_t nextTry = 0, nextHello = 0;

// The clock comes from the internet. 0: not known yet
uint32_t clockNow() { const time_t t = time(nullptr); return t > 1700000000 ? t : 0; }
uint32_t ageOf(const Weight &w) {
  const uint32_t age = !w.old ? (millis() - w.at) / 1000 : w.clock && clockNow() > w.clock ? clockNow() - w.clock : 0;
  return min(age, (uint32_t)(7 * 86400 - 600)); // The server takes nothing older
}
// What could not be sent survives a power cut. Written only when something waits, because the memory wears out.
bool stored = false;
void keepWaiting() {
  if (!waitingCount && !stored) return;
  for (int i = 0; i < waitingCount; i++) if (!waiting[i].old && !waiting[i].clock && clockNow()) waiting[i].clock = clockNow() - ageOf(waiting[i]);
  if (waitingCount) store.putBytes("waiting", waiting, waitingCount * sizeof(Weight)); else store.remove("waiting");
  stored = waitingCount > 0;
}
void readWaiting() {
  const size_t size = store.getBytesLength("waiting");
  if (!size || size > sizeof waiting || size % sizeof(Weight)) return;
  store.getBytes("waiting", waiting, size);
  waitingCount = size / sizeof(Weight);
  for (int i = 0; i < waitingCount; i++) waiting[i].old = true;
  stored = true;
}
void makeId(char *id) {
  uint8_t r[16];
  esp_fill_random(r, sizeof r);
  r[6] = (r[6] & 0x0F) | 0x40;
  r[8] = (r[8] & 0x3F) | 0x80;
  for (int i = 0, n = 0; i < 16; i++) { if (i == 4 || i == 6 || i == 8 || i == 10) id[n++] = '-'; n += sprintf(id + n, "%02x", r[i]); }
}
int post(const String &body, String &answer) {
  NetworkClientSecure client;
  client.setCACertBundle(certsStart, certsEnd - certsStart);
  client.setHandshakeTimeout(10);
  HTTPClient http;
  http.setConnectTimeout(8000);
  http.setTimeout(8000);
  if (!http.begin(client, SERVER)) return -1;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", "Bearer " + code);
  const int status = http.POST(body);
  answer = status > 0 ? http.getString() : "";
  http.end();
  Serial.printf("Server: %d %s\n", status, answer.c_str());
  return status;
}
// One value of the server's flat answer, such as {"status":"use","name":"Interior Cleaner","change":-35}
String valueOf(const String &answer, const char *key) {
  int from = answer.indexOf(String("\"") + key + "\":");
  if (from < 0) return "";
  from += strlen(key) + 3;
  const bool quoted = answer[from] == '"';
  if (quoted) from++;
  int to = from;
  while (to < (int)answer.length() && (quoted ? answer[to] != '"' : answer[to] != ',' && answer[to] != '}')) to++;
  return answer.substring(from, to);
}
// The new program that the server offers. Installed when nothing stands on the scale.
struct { int version = 0; size_t size = 0; String md5; } offer;
void readOffer(const String &answer) {
  const int version = valueOf(answer, "update").toInt();
  if (version > VERSION) { offer.version = version; offer.size = valueOf(answer, "size").toInt(); offer.md5 = valueOf(answer, "md5"); }
}
void updateProgram() {
  const auto o = offer;
  offer.version = 0;
  Serial.printf("Update to %d\n", o.version);
  say(0, "Aktualizacja", "Nie wyłączaj", "wagi");
  NetworkClientSecure client;
  client.setCACertBundle(certsStart, certsEnd - certsStart);
  client.setHandshakeTimeout(10);
  HTTPClient http;
  http.useHTTP10(true); // The plain file, never in chunks
  http.setConnectTimeout(8000);
  http.setTimeout(15000);
  bool ok = false;
  // The new program goes into the free half of the memory. The old one stays until the new one is complete and its checksum is right.
  if (o.md5.length() == 32 && http.begin(client, String(PROGRAM) + "?v=" + o.version) && http.GET() == 200 && Update.begin(o.size)) {
    Update.setMD5(o.md5.c_str());
    ok = Update.writeStream(http.getStream()) == o.size && Update.end();
    if (!ok) { Serial.println(Update.errorString()); Update.abort(); }
  }
  http.end();
  if (ok) { say(0, "Gotowe", "Uruchamiam", "ponownie"); soundSaved(); delay(500); ESP.restart(); }
  say(10000, "Aktualizacja", "nie udała się,", "waga działa dalej");
  soundError();
}
// A new program has to reach the server once. Until then, switching off and on brings the old one back.
extern "C" bool verifyRollbackLater() { return true; }
void keepProgram() {
  static bool kept = false;
  if (!kept) { kept = true; esp_ota_mark_app_valid_cancel_rollback(); }
}
void report(const String &answer) {
  const String status = valueOf(answer, "status"), name = valueOf(answer, "name");
  if (status == "unknown") { say(8000, "Nowa naklejka", "Przypisz ją", "w aplikacji"); soundUnknown(); }
  else if (status == "small") { say(30000, "Mały blat", "Postaw butelkę", "na małym blacie"); soundSmall(); weigher.again(millis()); }
  else if (status == "check") {
    const bool ok = valueOf(answer, "ok") == "true";
    String off = valueOf(answer, "change");
    if (off.toFloat() > 0) off = "+" + off;
    off.replace(".", ",");
    say(10000, ok ? "Waga dokładna" : "Skalibruj wagę", "Różnica", (off + " g").c_str());
    if (ok) soundSaved(); else soundError();
  }
  else if (status == "light") { say(8000, "Za lekka", name.c_str(), "Sprawdź butelkę"); soundError(); }
  else {
    const float change = valueOf(answer, "change").toFloat();
    String text = status == "same" ? "Bez zmian" : status == "use" ? "Zużyto " : status == "refill" ? "Dolano " : "";
    if (status == "use" || status == "refill") { text += String(fabsf(change), weigher.onSmall ? 1 : 0) + " g"; text.replace(".", ","); }
    say(8000, "Zapisane", name.c_str(), text.c_str());
    const String left = valueOf(answer, "left");
    const bool buy = valueOf(answer, "buy") == "true";
    if (left.length()) { const String place = valueOf(answer, "place"); thenSay(6000, buy ? "Zamów" : "W magazynie", place.length() ? "Zostało " + left : name, place.length() ? place : "Zostało " + left); }
    soundSaved();
    if (buy) light(GREEN, 4000, YELLOW, 8000);
    const float water = valueOf(answer, "water").toFloat(), concentrate = valueOf(answer, "concentrate").toFloat();
    if (water > 0 && concentrate > 0) {
      if (mixer.begin(weigher.onSmall ? small : big, water, concentrate, millis())) say(2500, "Rozcieńczanie", name.c_str(), "Najpierw woda");
      else { say(8000, "Za ciężkie", "Zrób mniej płynu"); soundError(); }
    }
  }
}
void sayStored() { say(6000, "Brak internetu", "Zapisane w wadze,", "wyślę później"); soundStored(); }
// Sends the oldest weight. "fresh": somebody stands there and waits for the sound.
void sendNext(bool fresh) {
  if (!waitingCount) return;
  if (WiFi.status() != WL_CONNECTED) { if (fresh) { keepWaiting(); sayStored(); } return; }
  Weight &w = waiting[0];
  if (w.old && w.clock && !clockNow() && millis() < 60000) { nextTry = millis() + 2000; if (fresh) { keepWaiting(); sayStored(); } return; } // Its age needs the clock
  char body[200];
  snprintf(body, sizeof body, "{\"id\":\"%s\",\"tag\":\"%s\",\"grams\":%.1f,\"scale\":\"%s\",\"age\":%lu}", w.id, w.tag, w.grams, w.onSmall ? "small" : "big", (unsigned long)ageOf(w));
  if (fresh) say(1000, "Wysyłam");
  String answer;
  const int status = post(body, answer);
  nextTry = millis();
  if (status == 200) { keepProgram(); readOffer(answer); }
  if (status == 200 || status == 400 || status == 409) {
    memmove(waiting, waiting + 1, --waitingCount * sizeof(Weight));
    keepWaiting();
    if (fresh && !waitingCount) { if (status == 200) report(answer); else { say(8000, "Błąd", "Zważ jeszcze raz"); soundError(); } }
  } else {
    if (fresh) keepWaiting();
    nextTry += 20000;
    if (fresh) { if (status == 401) { say(10000, "Zły kod", "Połącz wagę", "w aplikacji"); soundError(); } else sayStored(); }
  }
}
void keepWeight() {
  finished = true;
  if (waitingCount == MOST) memmove(waiting, waiting + 1, --waitingCount * sizeof(Weight));
  Weight &w = waiting[waitingCount++];
  makeId(w.id);
  strcpy(w.tag, weigher.last);
  w.grams = weigher.grams;
  w.onSmall = weigher.onSmall;
  w.at = millis();
  w.old = false;
  w.clock = clockNow();
  Serial.printf("Weight: %s %.1f g\n", w.tag, w.grams);
}

/* Settings page in the scale's own Wi-Fi */
WebServer web(80);
String escaped(String s) { s.replace("&", "&amp;"); s.replace("\"", "&quot;"); s.replace("<", "&lt;"); return s; }
String plateForm(const char *key, const char *title, const Plate &p) {
  return String("<h2>") + title + "</h2><p>" + (p.factor ? "Pokazuje <b data-g=" + String(key) + ">" + String(p.grams(), 1) + "</b> g" : String("<b>Jeszcze nieskalibrowany</b>")) +
    "</p><form method=post action=/zero><input type=hidden name=p value=" + key + "><button>1. Pusty blat: wyzeruj</button></form>"
    "<form method=post action=/cal><input type=hidden name=p value=" + key + "><label>2. Połóż znany ciężar i wpisz, ile waży (g)<input name=g inputmode=decimal required></label><button>Kalibruj</button></form>";
}
void showPage(const String &message = "") {
  String page = F("<!doctype html><html lang=pl><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Waga</title><style>body{font:17px system-ui;max-width:30rem;margin:0 auto;padding:16px}input,button{box-sizing:border-box;width:100%;min-height:48px;font:inherit;margin:4px 0 12px;padding:8px}button{background:#111;color:#fff;border:0;border-radius:8px}.m{padding:12px;background:#eee}</style><h1>Ustawienia wagi</h1>");
  page += "<p>Program " + String(VERSION) + "</p>";
  if (message.length()) page += "<p class=m>" + message + "</p>";
  page += "<p>Czytnik znaczników: <b>" + String(nfcWorks ? "działa" : "nie odpowiada, sprawdź przewody") + "</b></p>";
  page += plateForm("b", "Duży blat", big) + plateForm("s", "Mały blat", small);
  page += "<h2>Internet i aplikacja</h2><form method=post action=/save><label>Nazwa hotspotu<input name=n maxlength=32 required value=\"" + escaped(wifiName) + "\"></label>"
    "<label>Hasło hotspotu<input name=w type=password maxlength=63 placeholder=\"" + (wifiPassword.length() ? "zostaje bez zmian" : "") + "\"></label>"
    "<label>Kod z aplikacji<input name=c maxlength=24 autocapitalize=characters autocomplete=off placeholder=\"" + (code.length() ? "zostaje bez zmian" : "") + "\"></label><button>Zapisz i uruchom wagę</button></form>";
  page += F("<script>setInterval(()=>fetch('/g').then(r=>r.json()).then(j=>document.querySelectorAll('[data-g]').forEach(e=>e.textContent=j[e.dataset.g])).catch(()=>{}),1000)</script>");
  web.send(200, "text/html; charset=utf-8", page);
}
// Collects new readings without leaving the page
bool measure(Plate &p, bool zero = false) {
  if (zero) p.tare(); else p.clear();
  for (const uint32_t end = millis() + 5000; millis() < end; delay(1)) { readCells(); if (p.ready()) return true; }
  return false;
}
Plate &chosen() { return web.arg("p") == "s" ? small : big; }
void settings() {
  Serial.println("Settings");
  WiFi.mode(WIFI_AP);
  WiFi.softAP(SETUP_NAME, SETUP_PASSWORD);
  DNSServer dns;
  dns.start(53, "*", WiFi.softAPIP());
  say(0, "Wi-Fi: Waga", "hasło: wagawaga", "192.168.4.1");
  bool saved = false;
  web.on("/", HTTP_GET, [] { showPage(); });
  web.on("/g", HTTP_GET, [] { web.send(200, "application/json", "{\"b\":\"" + String(big.grams(), 1) + "\",\"s\":\"" + String(small.grams(), 1) + "\"}"); });
  web.on("/zero", HTTP_POST, [] {
    showPage(measure(chosen(), true) ? "Wyzerowane." : "Moduł wagi nie odpowiada. Sprawdź przewody.");
  });
  web.on("/cal", HTTP_POST, [] {
    Plate &p = chosen();
    String typed = web.arg("g");
    typed.replace(",", ".");
    const float g = typed.toFloat();
    if (g < 5 || g > p.rules.limit) return showPage("Ten ciężar nie pasuje do tego blatu.");
    if (!measure(p)) return showPage("Moduł wagi nie odpowiada. Sprawdź przewody.");
    const float factor = (p.mean() - p.zero) / g;
    if (fabsf(factor) < 1) return showPage("Waga nie zauważyła ciężaru. Sprawdź kable belki i czy blat nie opiera się o obudowę.");
    p.factor = factor;
    store.putFloat(&p == &small ? "small" : "big", factor);
    showPage("Skalibrowane.");
  });
  web.on("/save", HTTP_POST, [&saved] {
    String c = web.arg("c");
    c.replace(" ", "");
    c.toUpperCase();
    if (c.length() && c.length() != 16) return showPage("Kod ma 16 znaków. Sprawdź go w aplikacji.");
    wifiName = web.arg("n");
    store.putString("name", wifiName);
    if (web.arg("w").length()) store.putString("password", web.arg("w"));
    if (c.length()) store.putString("code", c);
    web.send(200, "text/html; charset=utf-8", "<!doctype html><meta charset=utf-8><p>Zapisane. Waga uruchamia się teraz ponownie.");
    saved = true;
  });
  web.onNotFound([] { web.sendHeader("Location", "http://192.168.4.1/"); web.send(302); });
  web.begin();
  note(1500, 100); note(2000, 100); note(2500, 100);
  while (!saved) { dns.processNextRequest(); web.handleClient(); readCells(); delay(1); }
  delay(1000);
  ESP.restart();
}
// Short press: both plates to zero. 5 seconds: settings.
void checkButton() {
  if (digitalRead(BUTTON)) return;
  const uint32_t pressed = millis();
  while (!digitalRead(BUTTON)) { if (millis() - pressed > 5000) settings(); delay(10); }
  if (millis() - pressed < 40) return;
  if (mixer.active) { mixer.cancel(); finished = true; say(3000, "Rozcieńczanie", "przerwane"); return note(1500, 80); }
  big.tare();
  small.tare();
  say(2000, "Wyzerowane");
  note(1500, 80);
}

void setup() {
  Serial.begin(115200);
  for (int pin : { BIG_SCK, SMALL_SCK }) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); }
  for (int pin : { BIG_DT, SMALL_DT }) pinMode(pin, INPUT);
  pinMode(BUTTON, INPUT_PULLUP);
  Serial2.begin(115200, SERIAL_8N1, NFC_FROM, NFC_TO);
  store.begin("scale");
  wifiName = store.getString("name", "");
  wifiPassword = store.getString("password", "");
  code = store.getString("code", "");
  big.factor = store.getFloat("big", 0);
  small.factor = store.getFloat("small", 0);
  readWaiting();
  lamp.ready = rmtInit(LIGHT, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_1, 10000000);
  if (lamp.ready) { lamp.now = BLUE; shine(DARK); }
  startScreen();
  say(0, "Uruchamiam");
  delay(300);
  nfcWorks = nfc.begin();
  if (!wifiName.length() || !code.length() || !big.factor) settings();
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(wifiName.c_str(), wifiPassword.c_str());
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  if (nfcWorks) soundTag(); else { say(8000, "Czytnik NFC", "nie odpowiada"); soundError(); }
}

void loop() {
  static uint32_t nextScan = 0, nextWifi = 30000;
  const uint32_t now = millis();
  const auto due = [now](uint32_t at) { return (int32_t)(now - at) >= 0; };
  readCells();
  updateLight();
  checkButton();
  if (mixer.active) {
    static bool stopped = false;
    if (!mixer.standing() || mixer.left() > 0) stopped = false;
    else if (!stopped) { stopped = true; light(RED, 1500); note(2700, 60); }
    switch (mixer.step(now)) {
      case Pour::next: say(2000, "Teraz koncentrat"); soundTag(); break;
      case Pour::tooMuch: say(3000, "Za mocne", "Dolej wody"); soundSmall(); break;
      case Pour::done: // The full bottle is weighed for the panel, as any other one
        weigher.grams = mixer.on().grams();
        keepWeight();
        sendNext(true);
        thenSay(5000, "Gotowe", "Zakręć i zamieszaj");
        break;
      case Pour::cancelled: finished = true; say(4000, "Rozcieńczanie", "przerwane"); break;
      case Pour::none: break;
    }
    showNow();
    delay(1);
    return;
  }
  if (weigher.wantsTag() && due(nextScan)) {
    nextScan = now + 300;
    char uid[24];
    if (!nfcWorks) nfcWorks = nfc.begin();
    const int found = nfcWorks ? nfc.read(uid) : -1;
    if (found < 0) { nfcWorks = false; nextScan = now + 3000; }
    nfc.field(false);
    if (found == 1) { weigher.found(uid, millis()); soundTag(); }
  }
  switch (weigher.step(millis())) {
    case Event::weighed: keepWeight(); sendNext(true); break;
    case Event::noTag: say(6000, "Nie widzę naklejki", "Przesuń butelkę", "w kółko"); soundError(); break;
    case Event::overload: finished = true; say(6000, "Za ciężkie", "Zdejmij z wagi"); soundError(); break;
    case Event::none: if (waitingCount && due(nextTry)) sendNext(false);
  }
  showNow();
  if (offer.version && !waitingCount && !big.loaded() && !small.loaded() && WiFi.status() == WL_CONNECTED) updateProgram();
  if (WiFi.status() != WL_CONNECTED) {
    nextHello = now;
    // The hotspot of a phone comes and goes
    if (due(nextWifi)) { nextWifi = now + 30000; WiFi.disconnect(); WiFi.begin(wifiName.c_str(), wifiPassword.c_str()); }
  } else if (due(nextHello) && !big.loaded()) {
    nextHello = now + 3600000;
    String answer;
    const int status = post("{\"hello\":true,\"version\":" + String(VERSION) + "}", answer);
    if (status == 200) { keepProgram(); readOffer(answer); }
    if (status == 401) soundError();
  }
  delay(1);
}
