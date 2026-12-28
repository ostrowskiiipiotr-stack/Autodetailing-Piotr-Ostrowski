#!/bin/bash
# Builds the program of the scale and puts it where the scale finds updates. Raise VERSION in waga/waga.ino first.
# Needs arduino-cli with esp32:esp32 and the library U8g2. "min_spiffs" leaves room for two programs, which updates need.
set -e
cd "$(dirname "$0")"
out=${1:-build}
"${ARDUINO_CLI:-arduino-cli}" compile -b esp32:esp32:esp32:PartitionScheme=min_spiffs --output-dir "$out" waga
cp "$out/waga.ino.bin" ../panel/waga.bin
version=$(sed -n 's/^const int VERSION = \([0-9]*\);.*/\1/p' waga/waga.ino)
echo "// Written by waga/release.sh: the newest program of the scale, panel/waga.bin
export default { version: $version, size: $(stat -c %s ../panel/waga.bin), md5: '$(md5sum ../panel/waga.bin | cut -d' ' -f1)' };" > ../worker/program.js
