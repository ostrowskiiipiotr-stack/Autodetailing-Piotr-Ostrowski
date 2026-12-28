// The small OLED in the lid of the electronics (128 x 64, SH1106, I2C). The scale also works without one.
#pragma once
#include <math.h>
#include <stdio.h>
#include <string.h>

// Draws into the memory of the display. No hardware in here, so it can be tested on a computer.
class Drawing {
 public:
  explicit Drawing(u8g2_t *u) : u8(u) {}
  // Up to three lines, the first one bold
  void lines(const char *title, const char *a = "", const char *b = "") {
    u8g2_ClearBuffer(u8);
    const bool full = *a && *b;
    centered(u8g2_font_helvB10_te, title, !*a && !*b ? 37 : full ? 16 : 26);
    if (*a) centered(u8g2_font_helvR10_te, a, full ? 37 : 48);
    if (*b) centered(u8g2_font_helvR10_te, b, 57);
  }
  void weight(float grams, bool fine, const char *text) {
    char number[16];
    // why: "-0" would look like a fault
    if (fabsf(grams) < (fine ? 0.05f : 0.5f)) grams = 0;
    snprintf(number, sizeof number, fine ? "%.1f" : "%.0f", grams);
    if (char *dot = strchr(number, '.')) *dot = ',';
    u8g2_ClearBuffer(u8);
    u8g2_SetFont(u8, u8g2_font_logisoso28_tn);
    const int w = u8g2_GetStrWidth(u8, number);
    u8g2_SetFont(u8, u8g2_font_helvB14_te);
    const int x = (128 - w - 6 - u8g2_GetStrWidth(u8, "g")) / 2;
    u8g2_DrawStr(u8, x + w + 6, 33, "g");
    u8g2_SetFont(u8, u8g2_font_logisoso28_tn);
    u8g2_DrawStr(u8, x, 33, number);
    centered(u8g2_font_helvR10_te, text, 57);
  }

 private:
  u8g2_t *u8;
  // Long names lose their end
  void centered(const uint8_t *font, const char *text, int y) {
    char s[64];
    snprintf(s, sizeof s, "%s", text);
    u8g2_SetFont(u8, font);
    size_t n = strlen(s);
    while (n && u8g2_GetUTF8Width(u8, s) > 128) {
      do n--; while (n && (s[n] & 0xC0) == 0x80); // A Polish letter takes two bytes
      s[n] = 0;
    }
    u8g2_DrawUTF8(u8, (128 - u8g2_GetUTF8Width(u8, s)) / 2, y, s);
  }
};
