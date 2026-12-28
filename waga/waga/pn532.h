// The part of the PN532 protocol that is needed to read the number of a tag, over its serial port (HSU, 115200 baud)
#pragma once
#include <Arduino.h>

class Pn532 {
 public:
  explicit Pn532(Stream &s) : port(s) {}

  bool begin() {
    const uint8_t wake[] = { 0x55, 0x55, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 };
    port.write(wake, sizeof wake);
    delay(5);
    const uint8_t normal[] = { 0x14, 0x01, 0x14, 0x01 }, retries[] = { 0x32, 0x05, 0xFF, 0x01, 0x02 };
    return command(normal, sizeof normal) >= 0 && command(retries, sizeof retries) >= 0;
  }
  bool field(bool on) { const uint8_t c[] = { 0x32, 0x01, (uint8_t)(on ? 1 : 0) }; return command(c, sizeof c) >= 0; }

  // -1: no answer from the reader, 0: no tag, 1: tag read. Only 7-byte numbers count: phones and bank cards show 4 bytes that may change.
  int read(char *uid) {
    const uint8_t c[] = { 0x4A, 0x01, 0x00 };
    const int n = command(c, sizeof c);
    if (n < 0) return -1;
    if (n < 6 || data[0] != 1 || data[5] != 7 || n < 13) return 0;
    for (int i = 0; i < 7; i++) sprintf(uid + i * 3, i < 6 ? "%02x:" : "%02x", data[6 + i]);
    return 1;
  }

 private:
  Stream &port;
  uint8_t data[64];

  int next(uint32_t until) {
    while ((int32_t)(until - millis()) > 0) { if (port.available()) return port.read(); delay(1); }
    return -1;
  }
  // Finds the start of a frame: 00 FF
  bool start(uint32_t until) {
    int before = -1;
    for (int b; (b = next(until)) >= 0; before = b) if (before == 0x00 && b == 0xFF) return true;
    return false;
  }
  // Returns the number of bytes of the answer that are in data, or -1
  int command(const uint8_t *body, uint8_t n) {
    while (port.available()) port.read();
    uint8_t frame[24] = { 0x00, 0x00, 0xFF, (uint8_t)(n + 1), (uint8_t)(0xFF - n), 0xD4 }, sum = 0xD4;
    for (int i = 0; i < n; i++) { frame[6 + i] = body[i]; sum += body[i]; }
    frame[6 + n] = (uint8_t)(0 - sum);
    port.write(frame, n + 8);
    const uint32_t until = millis() + 400;
    // First a short frame that confirms the command
    if (!start(until) || next(until) != 0x00 || next(until) != 0xFF) return -1;
    if (!start(until)) return -1;
    const int length = next(until), check = next(until);
    if (length < 2 || check < 0 || ((length + check) & 0xFF) || length - 2 > (int)sizeof data) return -1;
    const int from = next(until), answer = next(until);
    if (from != 0xD5 || answer != body[0] + 1) return -1;
    sum = from + answer;
    for (int i = 0; i < length - 2; i++) { const int b = next(until); if (b < 0) return -1; data[i] = b; sum += b; }
    const int last = next(until);
    return last >= 0 && (uint8_t)(sum + last) == 0 ? length - 2 : -1;
  }
};
