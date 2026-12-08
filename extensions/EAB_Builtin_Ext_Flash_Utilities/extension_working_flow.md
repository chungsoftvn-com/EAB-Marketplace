# Flash Utilities - Extension Working Flow

This document describes the **data structures** and the **execution flow** of the
`flash_utilities` extension, which ports the reference EVE Asset Builder flash tools
(`genflash.py`, `genflash_2x.py`, `flash_program_2x.py`) into a native Rust DLL
(`flash_cvt.dll`) loaded by `eab_tools.exe`.

---

## 1. Architecture overview

```
┌──────────────────────────────────────────────────────────────────┐
│ eab_tools.exe (Tauri host)                                       │
│   • parses CLI args                                              │
│   • resolves "bt82x flash_gen" → ext=flash_utilities               │
│   • LoadLibrary native/flash_cvt.dll                             │
│   • calls handle_cli_command(command, args_json, shared_state)   │
│   • prints DLL stdout + the result JSON                          │
└──────────────────────────────┬───────────────────────────────────┘
                               │ FFI (extern "C")
┌──────────────────────────────▼───────────────────────────────────┐
│ flash_cvt.dll (Rust cdylib)                                      │
│   handle_cli_command() → dispatch → FlashResult JSON             │
│   converter/                                                    │
│     flash_gen.rs   → AssetInfo + FlashBuilder → .bin/.json/.map/ │
│                      .edf/.c                                     │
│     sample_app.rs  → SampleApp_FlashGen (Jinja renderer)         │
│     jinja.rs       → minimal Jinja2-compatible renderer          │
│     flash_prog.rs  → ProgFlash.exe wrapper (hardware)            │
│     pyjson.rs      → Python json.dump(indent=2, ensure_ascii)    │
└──────────────────────────────────────────────────────────────────┘
```

The **manifest** declares the CLI surface:

```json
{
  "id": "flash_utilities",
  "ui": "ui.html",
  "cli_commands": ["bt82x flash_gen", "legacy flash_gen",
                   "bt82x flash_prog", "legacy flash_prog"],
  "app_dlls": ["native/flash_cvt.dll"]
}
```

---

## 2. FFI contract

`lib.rs` exports `handle_cli_command` and `free_rust_string` (same pattern as the
other extensions). `command` is e.g. `"bt82x flash_gen"`; `args_json` is a JSON
`["<asset>", "-o", "<dir>", "-n", "flash", ...]`. Returns a `FlashResult` JSON:

```json
{ "success": true,
  "output_files": [".../flash.bin", ".../flash.json", "...", ".../SampleApp_FlashGen"],
  "output_path": ".../flash.bin",
  "elapsed_ms": 40,
  "error": null,
  "output_size": 4096, "num_assets": 1, "flash_map": "Name ..." }
```

`output_size`, `num_assets` and `flash_map` are UI-enrichment fields.

---

## 3. Core data structures

### 3.1 `AssetInfo` (`flash_gen.rs`)

```rust
pub struct AssetInfo {
    asset_id: u32,            // sequential (0,1,2,...)
    name: String,             // file base name, or "EDF Block"
    asset_file: Option<String>,
    offset: u32,              // assigned in update_all_offset
    size: u32,                // unpadded data size
    compression_method: u8,   // EDF_RAW/ZIP/RELOCATE
    asset_type: u8,           // EDF_* constant (0x01..0xFE)
    sub_type: u16,
    width: u16, height: u16,
    predefined_offset: u32,
    num_pad: u32,             // padding (0xFF) bytes
    data: Vec<u8>,            // actual bytes (size + padding)
}
```

EDF constants (from `genflash.py`): `EDF_BLOB=0x01`, `EDF_BITMAP=0x02`,
`EDF_PALETTED_INDEX=0x03`, `EDF_PALETTED_LUT=0x04`, `EDF_ANIMATION_BT82X=0x21`,
`EDF_AUDIO_BT82X=0x31`, `EDF_VIDEO_BT82X=0x51`, `EDF_LEGACY_FONT_BT82X=0x80`,
`EDF_BLOCK=0xFD`, `EDF_USER_DATA=0xFE`.

### 3.2 `FlashBuilder` (`flash_gen.rs`)

```rust
pub struct FlashBuilder {
    edf: Vec<AssetInfo>,      // ordered asset list (dict order preserved)
    require_edf: bool,        // -d
    must_align: bool,         // !-k
    next_asset_id: u32,
}
```

Key operations:
- `add_asset` - assigns asset_id and applies `pad64` (only padding call; the
  reference pads once in `set_data`, so pad64 must NOT be called again in
  set_type/set_compression - double-padding was a bug fixed during the port).
- `create_edf_block` - if `-d` and no EDF_BLOCK exists, insert "EDF Block"
  (created after the blob, before the input assets).
- `update_all_offset`:
  - EDF block `size = 4 + N*18`, then aligned to 64 when `must_align` (offsets
    use the **aligned** size).
  - each asset gets `offset`, then `offset += size + num_pad`.
  - last asset padded to 4096 (0xFF).
  - `update_edf_block` writes the EDF payload: `"<HH"` (total, struct size=18)
    + per asset `"<HIIBBHHH"` (id, offset, size, compression, type, sub_type,
    width, height).

---

## 4. Asset type detection

`flash_gen` resolves each input file's type (highest priority first):

1. **Sidecar JSON** - `find_json` looks for `<stem>.json` (and two-extension
   stem), and `check_asset_in_json` matches if the asset filename is a substring
   of any `output_name` entry. `extract_json` maps `type`:
   - `bitmap` → `EDF_BITMAP`(2), subtype = format constant (ARGB1555=0 … YCBCR=28;
     ASTC → 0)
   - `bt81x font` → `EDF_LEGACY_FONT_BT82X`(0x80)
   - `animation` → `EDF_ANIMATION_BT82X`(0x21)
   - `audio` → `EDF_AUDIO_BT82X`(0x31), subtype from format + `playback_container`
     (RAW/WAV; ADPCM maps to the ULAW value)
   - `video` → `EDF_VIDEO_BT82X`(0x51), w/h from `resolution`/`demension`/`width`+`height`
   - anything else → `EDF_USER_DATA` (254)
   - `compressed:"yes"` → `EDF_ZIP`
2. **Extension** (last two suffixes): `.index.raw`→3, `.lut.raw`→4, `.wav`→0x31,
   `.avi`→0x51, `.reloc`→compression `EDF_RELOCATE`.
3. **Default** → `EDF_USER_DATA` (254).

---

## 5. `bt82x flash_gen` execution flow

```
run_flash_gen(args)
  ├─ parse flags: -o -n -b -d -k -I -g
  ├─ validate -o exists; gather input files (positional or -I list)
  ├─ FlashBuilder::new(require_edf=gen_edf, must_align=!no_align)
  ├─ blob first: AssetInfo(blob).set_type(EDF_BLOB)
  ├─ create_edf_block()                     (if -d)
  ├─ for each asset: AssetInfo(file) + find_json/extract_json + extension map
  ├─ update_all_offset()
  ├─ get_all_data() → .bin
  ├─ to_edf() → .edf   (column-aligned table)
  ├─ to_map()  → .map  (name/offset/padded-size table)
  ├─ to_c_map()→ .c    (flash_asset_list C source)
  ├─ write {name}.json (eab_version/chip_gen/assets[])
  ├─ sample_app::generate()  → SampleApp_FlashGen/  (when -g, default FT4222)
  └─ print console output (Flash Image/Map File/Description/Flash Map)
```

### Output files

```
<out>/<name>.bin      flash image (assets + 0xFF padding, 4K aligned)
<out>/<name>.json     {"eab_version":"4.3","chip_gen":"BT82x",
                        "input_name":[...],"output_name":"<name>.bin",
                        "output_size":N,"type":"FLASH_IMAGE","format":"BINARY",
                        "compressed":"no","assets":[{...}]}
<out>/<name>.map      Name : Offset : Padded Size table
<out>/<name>.edf      Name : ID : Offset : Size : Zip : Type : Sub-Type : Width : Height : Padding
<out>/<name>.c        flash_asset_index enum + flash_asset_list array
<out>/SampleApp_FlashGen/   EVE HAL project (25 files; tasks.json embeds output path)
```

All text outputs are CRLF (Python `open('w')` on Windows).

---

## 6. SampleApp generation (`sample_app.rs` + `jinja.rs`)

The templates are embedded at build time (from `dev/templates/`, copied from the
reference tools) into `templates_embedded.rs` by `build.rs`. Rendering uses a
minimal Jinja2-compatible engine supporting:

- `{{ expr }}` - variable / attribute / index access, function calls
- `{% if %} / {% elif %} / {% else %} / {% endif %}`
- `{% for x in list %} / {% endfor %}`
- `trim_blocks`, `lstrip_blocks`, `keep_trailing_newline`
- operators `==`, `!=`, `in`, `or`, `and`
- helper functions `ChipSupport`, `get_compression_enum_string`,
  `get_asset_type_enum_string`, `get_asset_subtype_enum_string`, `raise`

Files generated:
- `CMakeLists.txt`, `.vscode/{launch,tasks,c_cpp_properties}.json`
- `Src/{App.c, eve_example.h, eve_flash_block.c, eve_flash_helper.h/.c, eve_flash_list.c}`
- `Libs/EVE_HAL/{include,src,ports/eve_libft4222}/*`
- `Libs/ft4222/*` (static libs, copied byte-for-byte)

---

## 7. Matching the reference (accuracy)

Verified byte-for-byte against the reference exe for 8 scenarios (single PNG,
font raw+json, WAV, multi+reloc, blob, gen-EDF, no-align, blob+EDF):

| Output | Result |
|--------|--------|
| `.bin` / `.json` / `.map` / `.edf` / `.c` | 100 % identical |
| `SampleApp_FlashGen` (25 files) | 100 % identical (tasks.json normalized for output dir) |

Key facts that make it match:
- EDF struct `"<HIIBBHHH"` = 18 bytes; EDF block size `4 + N*18`, aligned to 64.
- Padding applied **once** (only in add_asset / set_data).
- `.json` writer = `json.dump(indent=2, ensure_ascii=True)` + CRLF.
- Jinja renderer output preserves the templates' CRLF and matches `trim_blocks`/
  `lstrip_blocks` semantics exactly.

---

## 8. Testing & speed reporting

Run:

```powershell
powershell -ExecutionPolicy Bypass -File dev\testscript\testscript_flash_utilities.ps1
```

The script runs **our** tool via `eab_tools.exe --ext_dir exts\flash_utilities` and
the **reference** exe with identical CLI args (only `-o` differs), then:

1. **Accuracy** - byte-compares every output file (tasks.json normalized for the
   output-dir path).
2. **Speed** - 3 report styles per test:
   - `timeReduced%` = `(Ref − Our) / Ref × 100`
   - `fasterPct%`   = `(Ref − Our) / Our × 100`
   - `ratio`        = `Ref / Our` (×)
3. **Overall summary** - table of all cases + aggregate speed.

Observed result (reference ≈ 300–780 ms/case, ours ≈ 65–145 ms/case):
**~5× faster**, ~80 % time reduced.

---

## 9. Building & deploying

```bash
cd dev
cargo build --release -p flash_cvt      # embeds templates via build.rs
copy target\release\flash_cvt.dll ..\native\flash_cvt.dll
```

`dev/release.sh` packages the source + `native/*.dll` + `manifest.json`/`ui.*` into
`exts/flash_utilities/release/flash_cvt_v<ver>_<ts>/`.

---

## 10. UI flow (`ui.html` / `ui.js`)

The tab runs in a sandboxed iframe; all backend access goes through a `postMessage`
bridge: `pickFiles`, `pickFolder`, `pickOutput`, `startJob`/`pollJob`/`cancelJob`,
`openOutputLocation`.

The document is **six tabs** (Flash Image Generator, Flash Programmer, Flash
Diagnostic, Sample Code, Supported Devices, Blob Release). Each tab is one
`.app-row.app-main` with its own columns; the workbench module splits them and
inserts a divider per boundary. Flash Programmer needs a selected device and Flash
Diagnostic a selected BT82X board (`syncTabAvailability` / `tabNeedsMet`); both tab
entries always open and look like any other tab; only their actions stay locked
(a click on a locked action blinks `#conn-card`). The other tabs are always open.

| Tab | left pane | right pane |
|---|---|---|
| generator | chip card + options | run bar, input queue, output rows |
| programmer | vertical operation rail | the selected page card + its console |
| diagnostic | run bar + TX/RX fields | output + what-it-does |
| sample code | the sample card | – |
| supported devices | the table card | – |
| blob release | the blob card (chip picker on top, README below) | – |

The generator, diagnostic, sample and device tabs are `.pane-split` rows; the blob
release tab is a single column (`.blob-release-pane`). The
generator puts the chip and options cards in its left column and separates them
from the run bar / input / output column with the draggable `#gen-divider`, so it
opens with its run bar too. The single `#chip-card` lives in the generator tab and
only selects the format the image is built for; every other tab runs against the
devices selected in the Connection panel (`#shell-side`), each with the EVE family
the scan detected on it. The command names the **tool family** the board is driven
by (`runTarget` → `bt81x flash_prog`); the host registers family names only and
forwards the name to the DLL unchanged, so a part name would come back as
`unknown command`. The part is resolved as: the board's
own report → a part another **connected** board reported (a Pico has no probe and
is wired to the same EVE) → the Generator's chip card. The same part supplies the
family and the legacy `--chip BT817/8`, never the tool that answered. The legacy
tool lists the adapter and then names the part (`Detected EVE Chip: BT817`), so
`SCAN_STEPS` asks it first and only falls back to BT82X. The BT82X tool names no
part and answers with the flash info block, so `scanAnswered` accepts it only when
the run succeeded: the legacy tool prints its `Found device:` lines before it
boots the EVE, and a boot failure on the wrong chip family must not count as an
answer. The Pico hint under the
lists prints the resolved chip ("The image is built for BT817") so a wrong chip is
visible before the run.
A Pico can only deploy an image, so while it is the only selected transport every
action except **Program** is disabled (`picoBlocksAction` drives the option list,
the run buttons and their tooltips) and a click on a wrapped action points back at
`#conn-card`. Detect, Read, Scan Block and Fix Block are BT82X-only
pages and are greyed out with a tooltip on any other chip. An FT4222 / MPSSE row
selected next to the Pico keeps every action it can run, and the Pico is skipped per
device (`skip Pico: a Pico only programs an image`). The backend keeps
`Pico programming supports --program <file> only.` for direct CLI use. The Pico row of that panel has no chip-ID probe of
its own - Scan ends with the same `--module Pico --pico-list` check, and Connect
opens the BOOTSEL guide modal (`#pico-guide`), which documents the
bundled `uf2conv4eve.exe` / `eve_flash_pico.uf2` / `flash_blob` files, the wiring
and the BOOTSEL steps - the row only turns Connected
when `uf2conv4eve --list` finds an `RPI-RP2` or `BTEVE-FLASH` volume. Connect is disabled
once a row is connected, and Disconnect / Reset / Select stay disabled until one
is. A row that becomes connected is added to `selectedDevices` by `applyHit` /
`probePico`, so a newly detected device is already Selected and Select only
toggles it off or back on. The SPI clock lives in the **Options** card under Connection (`syncConnOptions`
keeps it editable so a slower clock can be set before a scan, and gates the flash
chip type to a BT82X family), so
`scanArgs`, `checkTypeArgs`, `flashProgArgs` and the BBM LUT read all take the
frequency from that one field. The **Log** card under Options is a `<details>`
collapsed by default - its summary carries a dot when lines arrived while it was
shut - and it echoes every `flash_prog` command line and the output the vendor
tool returned (probes and runs alike, last 500 lines, `clearConnLog` empties it),
plus what the background USB watch saw, so a board that does not answer can be
diagnosed without leaving the app. The watch lives entirely in the extension:
`startUsbWatch` loops over the DLL's `usb-watch <ms>` command, which blocks until
the OS reports a device change, and `onUsbDevices` runs one quiet, passive probe
per change, retrying while the FTDI driver is still binding the new interface
(see *Background USB watch* in the README). The same handler drives the feedback
the user sees: `syncDevices` keeps an unplugged row in the list for one
`dev-leave` fade before removing it, and `deviceToast` repaints one corner card
(*Programmer connected* → *EVE device detected*, or *Device disconnected*) so a
plug or unplug is announced with the Log card still collapsed. Every host drop and pasted
path is routed through the single `window.eabOnDrop(paths, zone)` entry point;
`window.eabAddFiles` stays only as the fallback the shell uses when that hook is
missing, and a drop on the Program page's `#fp-file-list` goes to
`setFpImages(paths)` instead of the generator's asset queue.

```
User adds asset files / blob / output dir → "Build Flash Image"
  → startJob { command: "bt82x flash_gen", args: [assets, -o, -n, -b, -d/-k, -g] }
  → pollJob until done, the job's 0..100 progress fills the run bar and every row
  → UI shows stats (flash size, assets, time), output file list, flash map, result card
```

The Flash Programmer tab drives the vendor tool (`flash.exe` / `flash_2x.exe`)
through `startJob` with the same `flash_prog` switches the CLI takes; the
diagnostic tab fills the programmer's TX/RX fields and runs it, so both tabs keep
the same code path.

The Program page stacks its images above the Programmer Output console
(single-column page). Program runs `flash_prog` once
per queued image, sequentially, so each row gets its own progress bar:

```
drop / ＋ Add images… → state.fpFiles → #fp-file-list rows (× removes one)
Program → runFlashImages(action, devices, $out)        FP_PROGRAM_OPS
  fpBatchBegin(runs)  → ⏱ ticker every 200 ms, Add/Clear locked
  sizes     = fpFileSize(path) per image (API_EAB_readFileAsBase64 → b64Size)
  per device (family from the detected part):
    offset  = fpStartOffset()                           # #fp-offset, 0x… allowed
    per image, until the end of the queue:
      capacity = flashSizeOf(device)                     # parsed from the tool log
      if capacity && offset + size > capacity:
        paint this image and the rest 'does not fit · beyond N MB' and stop
      fpPaintRow(path, converting, …, '3/3 · 0x…')        # bar label ticks with the clock
      runFlashCommand(…)                                  # one flash_prog per image
      recordFlashSize(device, output)                    # last seen "Flash size : …"
      offset += padLength(size, #fp-pad)                 (64 by default, 0 = none)
  fpBatchEnd()  → ⏱ freezes at the total, Add/Clear released
```

There is no pause / resume / stop / cancel: the flash DLL ignores the host's
pause and control bytes and always waits for `flash_prog` to finish, so the queue
only reports progress. A job cancelled from the host's own task list still comes
back as `cancelled` and the loop moves on to the next image.

Every other file action (`--verify`, `--update`, `--newblob`) uses the first queued
image only. Detect, Read, Scan Block and Fix Block are BT82X pages
(`FP_BT82X_PAGES`): on a non-BT82X chip `fpPageHint` greys the rail entry, gives the
reason as its tooltip and `defaultFpAction` lands on the Program page instead. All
five rail entries therefore open on a BT82X board. `syncFpRun` repaints the rail on
every device/selection change, not only when the landing action moved, so selecting
a board re-gates the pages. `--program` is a separate gate (`programOff`):
`canProgram` allows only BT817, BT818 and BT82X, so the Program button and its
`#fp-action` entry stay disabled elsewhere and `runFlashProg` /
`runFlashImages` skip such a device with
`skip <dev>: Program is only available on BT817, BT818 and BT82X`. The UI no
longer offers `--write-nand` / `--write-nand-verify` (the DLL keeps them for CLI
parity).

