/* EVE register catalogue for EVE Live.
 *
 * Each register carries the generation that introduced it, so the picker only
 * offers registers the selected chip implements. `addr` is the absolute
 * address; the emulator maps the register block at 0x302000.
 */
(function (global) {
  'use strict';

  var GEN = { FT80X: 0, FT81X: 1, BT88X: 1, BT81X: 2, BT82X: 3 };

  function r(name, addr, min, note) {
    return { name: name, addr: addr >>> 0, min: min || 0, note: note || '' };
  }

  var REGISTERS = [
    r('REG_ID', 0x302000, 0, 'chip identification'),
    r('REG_FRAME', 0x302004, 0, 'frame counter'),
    r('REG_CLOCK', 0x302008, 0, 'millisecond clock'),
    r('REG_FREQUENCY', 0x30200C, 0, 'clock frequency'),
    r('REG_HCYCLE', 0x30202C, 0, 'horizontal total'),
    r('REG_HOFFSET', 0x302030, 0, 'horizontal offset'),
    r('REG_HSIZE', 0x302034, 0, 'horizontal active'),
    r('REG_HSYNC0', 0x302038, 0, 'horizontal sync start'),
    r('REG_HSYNC1', 0x30203C, 0, 'horizontal sync end'),
    r('REG_VCYCLE', 0x302040, 0, 'vertical total'),
    r('REG_VOFFSET', 0x302044, 0, 'vertical offset'),
    r('REG_VSIZE', 0x302048, 0, 'vertical active'),
    r('REG_VSYNC0', 0x30204C, 0, 'vertical sync start'),
    r('REG_VSYNC1', 0x302050, 0, 'vertical sync end'),
    r('REG_DLSWAP', 0x302054, 0, 'display-list swap control'),
    r('REG_ROTATE', 0x302058, 0, 'screen rotation'),
    r('REG_DITHER', 0x302060, 0, 'dither enable'),
    r('REG_SWIZZLE', 0x302064, 0, 'output swizzle'),
    r('REG_CSPREAD', 0x302068, 0, 'clock spread'),
    r('REG_PCLK_POL', 0x30206C, 0, 'pixel clock polarity'),
    r('REG_PCLK', 0x302070, 0, 'pixel clock divider'),
    r('REG_GPIO_DIR', 0x302194, 0, 'GPIO direction'),
    r('REG_GPIO', 0x302198, 0, 'GPIO value'),
    r('REG_CMD_READ', 0x3020F8, 0, 'coprocessor read pointer'),
    r('REG_CMD_WRITE', 0x3020FC, 0, 'coprocessor write pointer'),
    r('REG_CMD_DL', 0x302100, 0, 'display-list offset'),
    r('REG_TOUCH_MODE', 0x302104, 0, 'touch mode'),
    r('REG_CTOUCH_EXTENDED', 0x302108, 1, 'capacitive touch mode'),
    r('REG_TOUCH_RAW_XY', 0x302128, 0, 'raw touch position'),
    r('REG_TOUCH_SCREEN_XY', 0x30212C, 0, 'screen touch position'),
    r('REG_TOUCH_TAG', 0x302134, 0, 'tag under the touch'),
    r('REG_PLAYBACK_START', 0x3020B4, 1, 'audio buffer start'),
    r('REG_PLAYBACK_LENGTH', 0x3020B8, 1, 'audio buffer length'),
    r('REG_PLAYBACK_READPTR', 0x3020BC, 1, 'audio read pointer'),
    r('REG_PLAYBACK_FREQ', 0x3020C0, 1, 'audio sample rate'),
    r('REG_PLAYBACK_FORMAT', 0x3020C4, 1, 'audio format'),
    r('REG_PLAYBACK_LOOP', 0x3020C8, 1, 'audio loop'),
    r('REG_PLAYBACK_PLAY', 0x3020CC, 1, 'audio play'),
    r('REG_CMDB_SPACE', 0x302574, 2, 'command FIFO free space'),
    r('REG_CMDB_WRITE', 0x302578, 2, 'command FIFO write port'),
  ];

  function genOf(chip) {
    var key = String(chip || '').toUpperCase();
    var gen = (global.EVE && global.EVE.CHIP_GEN[key]) || key;
    var value = GEN[gen];
    return value === undefined ? GEN.BT82X : value;
  }

  function forChip(chip) {
    var g = genOf(chip);
    return REGISTERS.filter(function (entry) { return entry.min <= g; });
  }

  function byName(name, chip) {
    var key = String(name || '').toUpperCase();
    var list = forChip(chip);
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === key) return list[i];
    }
    return null;
  }

  function byAddress(address, chip) {
    var value = typeof address === 'number' ? address : parseInt(String(address || ''), 0);
    if (!isFinite(value)) return null;
    var list = forChip(chip);
    for (var i = 0; i < list.length; i++) {
      if (list[i].addr === (value >>> 0)) return list[i];
    }
    return null;
  }

  /** Resolve "REG_HSIZE" or "0x302034" to an absolute address. */
  function resolve(text, chip) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    var named = byName(raw, chip);
    if (named) return named.addr;
    var value = /^0x/i.test(raw) ? parseInt(raw, 16) : parseInt(raw, 10);
    return isFinite(value) ? (value >>> 0) : null;
  }

  /** Filter the catalogue by name or address fragment. */
  function search(query, chip) {
    var text = String(query || '').trim().toUpperCase();
    var list = forChip(chip);
    if (!text) return list;
    var hex = /^0X?[0-9A-F]+$/.test(text) ? parseInt(text.replace(/^0X/, ''), 16) : null;
    return list.filter(function (entry) {
      if (entry.name.indexOf(text) >= 0) return true;
      if (hex !== null && entry.addr === (hex >>> 0)) return true;
      return false;
    });
  }

  global.EVE_REGISTERS = {
    ALL: REGISTERS,
    forChip: forChip,
    byName: byName,
    byAddress: byAddress,
    resolve: resolve,
    search: search,
  };
})(window);
