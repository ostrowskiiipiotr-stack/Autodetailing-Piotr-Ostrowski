// What the scale does with its measurements. No hardware in here, so it can be tested on a computer.
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

struct PlateRules {
  float spread;   // g: a weight is steady when the last readings differ by less
  float minimum;  // g: less than this is an empty plate
  float zeroZone; // g: slow drift of an empty plate within this is corrected
  float limit;    // g: more than this overloads the cell
};
const PlateRules BIG = { 3.0f, 12.0f, 4.0f, 7000.0f }; // The cell takes 10 kg with the metal carrier and the plate. A full 5 l canister weighs about 5.5 kg
const PlateRules SMALL = { 0.2f, 3.0f, 0.5f, 1000.0f };

class Plate {
 public:
  explicit Plate(const PlateRules &r) : rules(r) {}
  const PlateRules &rules;
  float factor = 0; // Raw counts for one gram, 0 until calibrated
  double zero = 0;

  void add(int32_t raw) {
    readings[next] = raw;
    next = (next + 1) % N;
    if (count < N) count++;
    if (!zeroed) { if (count == N) { zero = mean(); zeroed = true; } return; }
    if (!factor || !steady()) return;
    const float g = grams();
    // Follow the drift of an empty plate. Clearly below zero: something stood on it when it was switched on.
    if (fabsf(g) < rules.zeroZone) zero += (mean() - zero) * 0.05;
    else if (g < 0) zero = mean();
  }
  // Old readings do not belong to what stands there now
  void clear() { count = 0; next = 0; }
  void tare() { zeroed = false; clear(); }
  bool ready() const { return zeroed && count == N; }
  double mean() const { double sum = 0; for (int i = 0; i < count; i++) sum += readings[i]; return count ? sum / count : 0; }
  float grams() const { return factor ? (mean() - zero) / factor : 0; }
  // The last three readings only, for a display that has to keep up with pouring
  float quick() const {
    if (!factor || count < 3) return grams();
    double sum = 0;
    for (int i = 1; i <= 3; i++) sum += readings[(next + N - i) % N];
    return (sum / 3 - zero) / factor;
  }
  bool steady() const {
    if (!ready() || !factor) return false;
    int32_t low = readings[0], high = readings[0];
    for (int i = 1; i < N; i++) { if (readings[i] < low) low = readings[i]; if (readings[i] > high) high = readings[i]; }
    return (high - low) / fabsf(factor) < rules.spread;
  }
  bool loaded() const { return ready() && grams() > rules.minimum; }

 private:
  static const int N = 12; // A bit more than a second at 10 readings per second
  int32_t readings[N] = {};
  int count = 0, next = 0;
  bool zeroed = false;
};

enum class Event { none, weighed, noTag, overload };

// Joins a tag with a weight. The tag is read by the antenna under the big plate; a small bottle is held there first and then put on the small plate.
class Weigher {
 public:
  Weigher(Plate &b, Plate &s) : big(b), small(s) {}
  char tag[32] = "", last[32] = ""; // The tag that waits for its weight, and the one of the last weight
  float grams = 0;
  bool onSmall = false;

  // True while the reader should look for a tag. Its field disturbs the weighing, so it is off at other times.
  bool wantsTag() const { return !tag[0] && !waiting[0]; }
  void found(const char *uid, uint32_t now) {
    strncpy(tag, uid, sizeof tag - 1);
    since = now;
    // Only what is measured without the reader's field counts
    if (big.ready()) big.clear();
  }
  // The server wants this bottle on the small plate, so its tag stays valid
  void again(uint32_t now) { since = now; keep = true; }

  Event step(uint32_t now) {
    Plate *plates[2] = { &big, &small };
    for (int i = 0; i < 2; i++) {
      Plate &p = *plates[i];
      if (!p.ready() || !p.factor) continue;
      if (!p.loaded()) { waiting[i] = warned[i] = false; loadedAt[i] = 0; continue; }
      if (!loadedAt[i]) loadedAt[i] = now ? now : 1;
      if (waiting[i] || !p.steady()) continue;
      if (p.grams() > p.rules.limit) { waiting[i] = true; return Event::overload; }
      if (tag[0]) {
        grams = p.grams();
        onSmall = i == 1;
        waiting[i] = true;
        strcpy(last, tag);
        tag[0] = 0;
        return Event::weighed;
      }
      if (!warned[i] && now - loadedAt[i] > 4000) { warned[i] = true; return Event::noTag; }
    }
    if (keep) { keep = false; strcpy(tag, last); since = now; }
    if (tag[0] && now - since > 30000) tag[0] = 0;
    return Event::none;
  }

 private:
  Plate &big, &small;
  bool waiting[2] = {}, warned[2] = {}, keep = false; // waiting: already weighed, until the plate is empty
  uint32_t loadedAt[2] = {}, since = 0;
};

enum class Pour { none, next, done, tooMuch, cancelled };

// Leads through a mixture. Water comes first: that foams less, and acids must go into the water and not the other way round.
// The concentrate is worked out from the water that is really in the bottle, so nobody has to pour to the gram.
class Mixer {
 public:
  bool active = false, water = true; // water: that is what is poured now
  bool begin(Plate &p, float waterGrams, float concentrateGrams, uint32_t now) {
    if (waterGrams <= 0 || concentrateGrams <= 0) return false;
    if (p.grams() + waterGrams + concentrateGrams > p.rules.limit) return false;
    plate = &p;
    share = concentrateGrams / waterGrams;
    from = p.grams();
    target = waterGrams;
    poured = 0;
    water = true;
    corrected = false;
    active = true;
    touched = now;
    return true;
  }
  void cancel() { active = false; }
  bool standing() const { return plate->loaded(); }
  bool fine() const { return &plate->rules == &SMALL; }
  Plate &on() const { return *plate; }
  float left() const { return target - (plate->quick() - from); }
  Pour step(uint32_t now) {
    if (!active) return Pour::none;
    const float g = plate->quick();
    if (fabsf(g - seen) > plate->rules.spread) { seen = g; touched = now; }
    if (now - touched > 600000) { active = false; return Pour::cancelled; }
    if (!plate->loaded() || !plate->steady()) return Pour::none; // Taken off to shake it, or still pouring
    const float in = plate->grams() - from, slack = plate->rules.spread / 3;
    if (in < target - fmaxf(slack, target * (water && !corrected ? 0.005f : 0.03f))) return Pour::none;
    from = plate->grams();
    touched = now;
    if (water) {
      poured += in;
      if (corrected) { active = false; return Pour::done; }
      water = false;
      target = poured * share;
      return Pour::next;
    }
    // Too much concentrate can only be put right with more water
    const float more = in / share - poured;
    if (more > poured * 0.05f && in - target > plate->rules.spread * 0.7f && plate->grams() + more < plate->rules.limit) {
      water = corrected = true;
      target = more;
      return Pour::tooMuch;
    }
    active = false;
    return Pour::done;
  }

 private:
  Plate *plate = nullptr;
  float share = 0, from = 0, target = 0, poured = 0, seen = 0;
  bool corrected = false;
  uint32_t touched = 0;
};
