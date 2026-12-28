// Scale for detailing bottles: reads the NFC tag under the bottle, weighs it and sends the weight to the panel.
// ESP32 (38-pin NodeMCU), two HX711 with load cells of 10 kg and 1 kg, PN532 over serial. Wiring and calibration: ../instrukcja.html
#include <DNSServer.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>
#include "logic.h"
#include "pn532.h"

const char SERVER[] = "https://piotr-ostrowski-autodetailing.de/api/scale";
const char SETUP_NAME[] = "Waga", SETUP_PASSWORD[] = "wagawaga"; // Only reachable while somebody holds the button for 5 seconds
const int BIG_DT = 32, BIG_SCK = 33, SMALL_DT = 25, SMALL_SCK = 26, NFC_FROM = 16, NFC_TO = 17, BUZZER = 27, BUTTON = 13;

extern const uint8_t certsStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t certsEnd[] asm("_binary_x509_crt_bundle_end");

Preferences store;
Plate big(BIG), small(SMALL);
Weigher weigher(big, small);
Pn532 nfc(Serial2);
bool nfcWorks = false;
String wifiName, wifiPassword, code;

/* Sounds */
void note(int hertz, int ms) { tone(BUZZER, hertz); delay(ms); noTone(BUZZER); delay(50); }
void soundTag() { note(2000, 60); }
void soundSaved() { note(2000, 100); note(2700, 180); }
void soundStored() { note(2000, 700); }                                  // No internet, sent later
void soundUnknown() { for (int i = 0; i < 3; i++) note(2700, 90); }      // Tag without a bottle: assign it in the panel
void soundSmall() { note(2700, 120); note(2000, 120); note(2700, 120); note(2000, 120); } // Put it on the small plate
void soundError() { note(500, 600); }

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
struct Weight { char id[37]; char tag[32]; float grams; bool onSmall; uint32_t at; };
const int MOST = 50;
Weight waiting[MOST];
int waitingCount = 0;
uint32_t nextTry = 0, nextHello = 0;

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
void report(const String &answer) {
  const auto is = [&](const char *s) { return answer.indexOf(String("\"") + s + "\"") >= 0; };
  if (is("unknown")) soundUnknown();
  else if (is("small")) { soundSmall(); weigher.again(millis()); }
  else if (is("canister") || is("light")) soundError();
  else soundSaved();
}
// Sends the oldest weight. "fresh": somebody stands there and waits for the sound.
void sendNext(bool fresh) {
  if (!waitingCount) return;
  if (WiFi.status() != WL_CONNECTED) { if (fresh) soundStored(); return; }
  Weight &w = waiting[0];
  char body[200];
  snprintf(body, sizeof body, "{\"id\":\"%s\",\"tag\":\"%s\",\"grams\":%.1f,\"scale\":\"%s\",\"age\":%lu}", w.id, w.tag, w.grams, w.onSmall ? "small" : "big", (unsigned long)((millis() - w.at) / 1000));
  String answer;
  const int status = post(body, answer);
  nextTry = millis();
  if (status == 200 || status == 400 || status == 409) {
    memmove(waiting, waiting + 1, --waitingCount * sizeof(Weight));
    if (fresh && !waitingCount) { if (status == 200) report(answer); else soundError(); }
  } else {
    nextTry += 20000;
    if (fresh) { if (status == 401) soundError(); else soundStored(); }
  }
}
void keepWeight() {
  if (waitingCount == MOST) memmove(waiting, waiting + 1, --waitingCount * sizeof(Weight));
  Weight &w = waiting[waitingCount++];
  makeId(w.id);
  strcpy(w.tag, weigher.last);
  w.grams = weigher.grams;
  w.onSmall = weigher.onSmall;
  w.at = millis();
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
  bool finished = false;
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
  web.on("/save", HTTP_POST, [&finished] {
    String c = web.arg("c");
    c.replace(" ", "");
    c.toUpperCase();
    if (c.length() && c.length() != 16) return showPage("Kod ma 16 znaków. Sprawdź go w aplikacji.");
    wifiName = web.arg("n");
    store.putString("name", wifiName);
    if (web.arg("w").length()) store.putString("password", web.arg("w"));
    if (c.length()) store.putString("code", c);
    web.send(200, "text/html; charset=utf-8", "<!doctype html><meta charset=utf-8><p>Zapisane. Waga uruchamia się teraz ponownie.");
    finished = true;
  });
  web.onNotFound([] { web.sendHeader("Location", "http://192.168.4.1/"); web.send(302); });
  web.begin();
  note(1500, 100); note(2000, 100); note(2500, 100);
  while (!finished) { dns.processNextRequest(); web.handleClient(); readCells(); delay(1); }
  delay(1000);
  ESP.restart();
}
// Short press: both plates to zero. 5 seconds: settings.
void checkButton() {
  if (digitalRead(BUTTON)) return;
  const uint32_t pressed = millis();
  while (!digitalRead(BUTTON)) { if (millis() - pressed > 5000) settings(); delay(10); }
  if (millis() - pressed < 40) return;
  big.tare();
  small.tare();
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
  delay(300);
  nfcWorks = nfc.begin();
  if (!wifiName.length() || !code.length() || !big.factor) settings();
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(wifiName.c_str(), wifiPassword.c_str());
  if (nfcWorks) soundTag(); else soundError();
}

void loop() {
  static uint32_t nextScan = 0, nextWifi = 30000;
  const uint32_t now = millis();
  const auto due = [now](uint32_t at) { return (int32_t)(now - at) >= 0; };
  readCells();
  checkButton();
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
    case Event::noTag: case Event::overload: soundError(); break;
    case Event::none: if (waitingCount && due(nextTry)) sendNext(false);
  }
  if (WiFi.status() != WL_CONNECTED) {
    nextHello = now;
    // The hotspot of a phone comes and goes
    if (due(nextWifi)) { nextWifi = now + 30000; WiFi.disconnect(); WiFi.begin(wifiName.c_str(), wifiPassword.c_str()); }
  } else if (due(nextHello) && !big.loaded()) {
    nextHello = now + 3600000;
    String answer;
    if (post("{\"hello\":true}", answer) == 401) soundError();
  }
  delay(1);
}
