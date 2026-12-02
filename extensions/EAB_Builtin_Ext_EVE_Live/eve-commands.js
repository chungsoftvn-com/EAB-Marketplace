/* EVE command catalogue for EVE Live.
 *
 * Opcodes follow the EVE GPU definitions (BT81x/BT82x). Each entry carries the
 * generation that introduced it (`min`), so the editor only offers commands the
 * selected chip can run. Display-list commands whose arguments live inside the
 * opcode word describe them as `fields` (shift/bits/scale); that is what lets
 * the editor encode a typed line and disassemble a read-back list.
 *
 * `enums` maps an argument index to a name→value table, so an argument can be
 * written as a constant (`BEGIN(RECTS)`) and read back the same way.
 */
(function (global) {
  'use strict';

  // Display-list primitives (BEGIN argument).
  var PRIM = {
    BITMAPS: 1,
    POINTS: 2,
    LINES: 3,
    LINE_STRIP: 4,
    EDGE_STRIP_R: 5,
    EDGE_STRIP_L: 6,
    EDGE_STRIP_A: 7,
    EDGE_STRIP_B: 8,
    RECTS: 9,
  };

  var BITMAP_FORMAT = {
    ARGB1555: 1, L1: 2, L4: 3, L8: 4, RGB332: 5, ARGB2: 6, ARGB4: 7,
    RGB565: 8, TEXT8X8: 9, TEXTVGA: 10, BARGRAPH: 11,
    PALETTED565: 12, PALETTED4444: 13, PALETTED8: 14, L2: 15, COMPRESSED: 16,
  };
  var FILTER = { NEAREST: 0, BILINEAR: 1 };
  var WRAP = { BORDER: 0, REPEAT: 1 };
  var ALPHA_FUNC = {
    NEVER: 0, LESS: 1, LEQUAL: 2, GREATER: 3, GEQUAL: 4, EQUAL: 5, NOTEQUAL: 6, ALWAYS: 7,
  };
  var BLEND = {
    ZERO: 0, ONE: 1, SRC_ALPHA: 2, DST_ALPHA: 3,
    ONE_MINUS_SRC_ALPHA: 4, ONE_MINUS_DST_ALPHA: 5,
  };
  var STENCIL_OP = { KEEP: 0, ZERO: 1, REPLACE: 2, INCR: 3, DECR: 4, INVERT: 5 };
  var BOOL = { OFF: 0, ON: 1 };

  // Chip generations, oldest first. `min` on a command is an index into this.
  var GEN = { FT80X: 0, FT81X: 1, BT88X: 1, BT81X: 2, BT82X: 3 };
  var CHIP_GEN = {
    FT800: 'FT80X', FT801: 'FT80X',
    FT810: 'FT81X', FT811: 'FT81X', FT812: 'FT81X', FT813: 'FT81X',
    BT880: 'BT88X', BT881: 'BT88X', BT882: 'BT88X', BT883: 'BT88X',
    BT815: 'BT81X', BT816: 'BT81X', BT817: 'BT81X', BT818: 'BT81X',
    BT820: 'BT82X',
  };
  var CHIP_ORDER = ['FT80X', 'FT81X', 'BT88X', 'BT81X', 'BT82X'];
  var CHIP_PARTS = {
    FT80X: ['FT800', 'FT801'],
    FT81X: ['FT810', 'FT811', 'FT812', 'FT813'],
    BT88X: ['BT880', 'BT881', 'BT882', 'BT883'],
    BT81X: ['BT815', 'BT816', 'BT817', 'BT818'],
    BT82X: ['BT820'],
  };

  function f(shift, bits, scale) {
    return { shift: shift, bits: bits, scale: scale || 0 };
  }

  function cmd(name, op, args, min, fields, mask, enums) {
    return {
      name: name,
      op: op >>> 0,
      args: args || [],
      min: min || 0,
      fields: fields || [],
      mask: mask === undefined ? 0xFF000000 : (mask >>> 0),
      enums: enums || null,
    };
  }

  // Coprocessor commands: opcode plus one word per argument.
  var COPRO = [
    cmd('CMD_DLSTART', 0xFFFFFF00, [], 0),
    cmd('CMD_SWAP', 0xFFFFFF01, [], 0),
    cmd('CMD_INTERRUPT', 0xFFFFFF02, [], 1),
    cmd('CMD_BGCOLOR', 0xFFFFFF09, ['rgb'], 1),
    cmd('CMD_FGCOLOR', 0xFFFFFF0A, ['rgb'], 1),
    cmd('CMD_GRADIENT', 0xFFFFFF0B, ['x0', 'y0', 'rgb0', 'x1', 'y1', 'rgb1'], 2),
    cmd('CMD_TEXT', 0xFFFFFF0C, ['x', 'y', 'font', 'options', 's'], 1),
    cmd('CMD_BUTTON', 0xFFFFFF0D, ['x', 'y', 'w', 'h', 'font', 'options', 's'], 1),
    cmd('CMD_KEYS', 0xFFFFFF0E, ['x', 'y', 'w', 'h', 'font', 'options', 's'], 1),
    cmd('CMD_PROGRESS', 0xFFFFFF0F, ['x', 'y', 'w', 'h', 'options', 'val', 'range'], 1),
    cmd('CMD_SLIDER', 0xFFFFFF10, ['x', 'y', 'w', 'h', 'options', 'val', 'range'], 1),
    cmd('CMD_SCROLLBAR', 0xFFFFFF11, ['x', 'y', 'w', 'h', 'options', 'val', 'size', 'range'], 1),
    cmd('CMD_TOGGLE', 0xFFFFFF12, ['x', 'y', 'w', 'font', 'options', 'state', 's'], 1),
    cmd('CMD_GAUGE', 0xFFFFFF13, ['x', 'y', 'r', 'options', 'major', 'minor', 'val', 'range'], 1),
    cmd('CMD_CLOCK', 0xFFFFFF14, ['x', 'y', 'r', 'options', 'h', 'm', 's', 'ms'], 1),
    cmd('CMD_SPINNER', 0xFFFFFF16, ['x', 'y', 'r', 'options'], 1),
    cmd('CMD_STOP', 0xFFFFFF17, [], 1),
    cmd('CMD_MEMCRC', 0xFFFFFF18, ['ptr', 'num', 'result'], 1),
    cmd('CMD_REGREAD', 0xFFFFFF19, ['ptr', 'result'], 1),
    cmd('CMD_MEMWRITE', 0xFFFFFF1A, ['ptr', 'num'], 1),
    cmd('CMD_MEMSET', 0xFFFFFF1B, ['ptr', 'value', 'num'], 1),
    cmd('CMD_MEMZERO', 0xFFFFFF1C, ['ptr', 'num'], 1),
    cmd('CMD_MEMCPY', 0xFFFFFF1D, ['dest', 'src', 'num'], 1),
    cmd('CMD_APPEND', 0xFFFFFF1E, ['ptr', 'num'], 2),
    cmd('CMD_SNAPSHOT', 0xFFFFFF1F, ['ptr'], 2),
    cmd('CMD_INFLATE', 0xFFFFFF22, ['ptr'], 1),
    cmd('CMD_GETPTR', 0xFFFFFF23, ['result'], 1),
    cmd('CMD_LOADIMAGE', 0xFFFFFF24, ['ptr', 'options'], 1),
    cmd('CMD_GETPROPS', 0xFFFFFF25, ['ptr', 'w', 'h'], 1),
    cmd('CMD_LOADIDENTITY', 0xFFFFFF26, [], 1),
    cmd('CMD_TRANSLATE', 0xFFFFFF27, ['tx', 'ty'], 1),
    cmd('CMD_SCALE', 0xFFFFFF28, ['sx', 'sy'], 1),
    cmd('CMD_ROTATE', 0xFFFFFF29, ['a'], 1),
    cmd('CMD_SETMATRIX', 0xFFFFFF2A, [], 1),
    cmd('CMD_SETFONT', 0xFFFFFF2B, ['font', 'ptr'], 1),
    cmd('CMD_TRACK', 0xFFFFFF2C, ['x', 'y', 'w', 'h', 'tag'], 1),
    cmd('CMD_DIAL', 0xFFFFFF2D, ['x', 'y', 'r', 'options', 'val', 'range'], 1),
    cmd('CMD_NUMBER', 0xFFFFFF2E, ['x', 'y', 'font', 'options', 'n'], 1),
    cmd('CMD_GRADCOLOR', 0xFFFFFF34, ['rgb'], 2),
    cmd('CMD_PLAYVIDEO', 0xFFFFFF3A, ['options'], 2),
    cmd('CMD_ROMFONT', 0xFFFFFF3F, ['font', 'romslot'], 2),
    cmd('CMD_SETFONT2', 0xFFFFFF3B, ['font', 'ptr', 'firstchar'], 2),
    cmd('CMD_VIDEOSTART', 0xFFFFFF40, [], 2),
    cmd('CMD_VIDEOFRAME', 0xFFFFFF41, ['ptr', 'result'], 2),
    cmd('CMD_MEDIAFIFO', 0xFFFFFF39, ['ptr', 'size'], 2),
    cmd('CMD_FLASHFAST', 0xFFFFFF3C, ['result'], 2),
    cmd('CMD_FLASHSPIDESEL', 0xFFFFFF44, [], 2),
    cmd('CMD_FLASHSPITX', 0xFFFFFF45, ['num'], 2),
    cmd('CMD_FLASHSPIRX', 0xFFFFFF46, ['ptr', 'num'], 2),
    cmd('CMD_FLASHSOURCE', 0xFFFFFF47, ['ptr'], 2),
    cmd('CMD_CLEARCACHE', 0xFFFFFF4F, [], 2),
    cmd('CMD_NOP', 0xFFFFFF50, [], 1),
    cmd('CMD_RETURN', 0xFFFFFF5A, [], 2),
    cmd('CMD_CALLLIST', 0xFFFFFF5B, ['ptr'], 2),
    cmd('CMD_NEWLIST', 0xFFFFFF5C, ['ptr'], 2),
    cmd('CMD_ENDLIST', 0xFFFFFF5D, [], 2),
  ];

  // Display-list commands. `fields` are the arguments packed into the opcode.
  var DL = [
    cmd('CLEAR_COLOR_RGB', 0x02000000, ['rgb'], 0, [f(0, 24)]),
    cmd('CLEAR', 0x26000000, ['c', 's', 't'], 0, [f(2, 1), f(6, 1), f(7, 1)]),
    cmd('COLOR_RGB', 0x04000000, ['rgb'], 0, [f(0, 24)]),
    cmd('COLOR_A', 0x10000000, ['alpha'], 0, [f(0, 8)]),
    cmd('TAG', 0x03000000, ['tag'], 0, [f(0, 8)]),
    cmd('TAG_MASK', 0x14000000, ['mask'], 1, [f(0, 1)], undefined, { 0: BOOL }),
    cmd('POINT_SIZE', 0x0D000000, ['size'], 0, [f(0, 13)]),
    cmd('LINE_WIDTH', 0x0E000000, ['width'], 0, [f(0, 12)]),
    cmd('BEGIN', 0x1F000000, ['prim'], 0, [f(0, 4)], undefined, { 0: PRIM }),
    cmd('END', 0x21000000, [], 0),
    cmd('VERTEX2F', 0x40000000, ['x', 'y'], 0, [f(15, 15, 16), f(0, 15, 16)], 0xC0000000),
    cmd('VERTEX2II', 0x80000000, ['x', 'y', 'handle', 'cell'], 0,
      [f(21, 9), f(12, 9), f(7, 5), f(0, 7)], 0xC0000000),
    cmd('BITMAP_HANDLE', 0x05000000, ['handle'], 0, [f(0, 5)]),
    cmd('BITMAP_SOURCE', 0x01000000, ['addr'], 0, [f(0, 22)]),
    cmd('BITMAP_LAYOUT', 0x07000000, ['format', 'linestride', 'height'], 0,
      [f(19, 5), f(9, 10), f(0, 9)], undefined, { 0: BITMAP_FORMAT }),
    cmd('BITMAP_SIZE', 0x08000000, ['filter', 'wrapx', 'wrapy', 'width', 'height'], 0,
      [f(20, 1), f(19, 1), f(18, 1), f(9, 9), f(0, 9)], undefined,
      { 0: FILTER, 1: WRAP, 2: WRAP }),
    cmd('BITMAP_TRANSFORM_A', 0x15000000, ['a'], 1, [f(0, 17)]),
    cmd('BITMAP_TRANSFORM_B', 0x16000000, ['b'], 1, [f(0, 17)]),
    cmd('BITMAP_TRANSFORM_C', 0x17000000, ['c'], 1, [f(0, 17)]),
    cmd('BITMAP_TRANSFORM_D', 0x18000000, ['d'], 1, [f(0, 17)]),
    cmd('BITMAP_TRANSFORM_E', 0x19000000, ['e'], 1, [f(0, 17)]),
    cmd('BITMAP_TRANSFORM_F', 0x1A000000, ['f'], 1, [f(0, 17)]),
    cmd('CELL', 0x06000000, ['cell'], 0, [f(0, 7)]),
    cmd('TEXT', 0x2A000000, ['x', 'y', 'font', 'options'], 0,
      [f(21, 9), f(12, 9), f(7, 5), f(0, 7)]),
    cmd('ALPHA_FUNC', 0x09000000, ['func', 'ref'], 1, [f(8, 3), f(0, 8)], undefined,
      { 0: ALPHA_FUNC }),
    cmd('BLEND_FUNC', 0x0B000000, ['src', 'dst'], 1, [f(3, 3), f(0, 3)], undefined,
      { 0: BLEND, 1: BLEND }),
    cmd('STENCIL_FUNC', 0x0A000000, ['func', 'ref', 'mask'], 1,
      [f(16, 3), f(8, 8), f(0, 8)], undefined, { 0: ALPHA_FUNC }),
    cmd('STENCIL_OP', 0x0C000000, ['sfail', 'spass'], 1, [f(3, 3), f(0, 3)], undefined,
      { 0: STENCIL_OP, 1: STENCIL_OP }),
    cmd('STENCIL_MASK', 0x13000000, ['mask'], 1, [f(0, 8)]),
    cmd('SCISSOR_XY', 0x1B000000, ['x', 'y'], 1, [f(11, 11), f(0, 11)]),
    cmd('SCISSOR_SIZE', 0x1C000000, ['width', 'height'], 1, [f(12, 12), f(0, 12)]),
    cmd('SAVE_CONTEXT', 0x22000000, [], 1),
    cmd('RESTORE_CONTEXT', 0x23000000, [], 1),
    cmd('RETURN', 0x24000000, [], 1),
    cmd('MACRO', 0x25000000, ['m'], 1, [f(0, 1)], undefined, { 0: BOOL }),
    cmd('CALL', 0x1D000000, ['dest'], 1, [f(0, 16)]),
    cmd('JUMP', 0x1E000000, ['dest'], 1, [f(0, 16)]),
    cmd('NOP', 0x2D000000, [], 0),
  ];

  COPRO.forEach(function (e) { e.kind = 'copro'; });
  DL.forEach(function (e) { e.kind = 'dl'; });

  function genOf(chip) {
    var key = String(chip || '').toUpperCase();
    var gen = CHIP_GEN[key] || key;
    var value = GEN[gen];
    return value === undefined ? GEN.BT82X : value;
  }

  function commands(kind, chip) {
    var g = genOf(chip);
    var list = kind === 'copro' ? COPRO : DL;
    return list.filter(function (e) { return e.min <= g; });
  }

  function allCommands(chip) {
    return commands('copro', chip).concat(commands('dl', chip));
  }

  function findCommand(name, chip) {
    var key = String(name || '').toUpperCase();
    if (!key) return null;
    var list = allCommands(chip);
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === key) return list[i];
    }
    return null;
  }

  /** The name→value table for one argument, or null when it is a plain number. */
  function argEnum(entry, index) {
    return (entry && entry.enums && entry.enums[index]) || null;
  }

  function maskOf(bits) {
    return bits >= 32 ? 0xFFFFFFFF : ((1 << bits) - 1);
  }

  /** Encode one command into its word list. */
  function encode(entry, args) {
    var head = entry.op >>> 0;
    var fields = entry.fields || [];
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var value = args[i] || 0;
      if (field.scale) value = value * field.scale;
      head = (head | ((value & maskOf(field.bits)) << field.shift)) >>> 0;
    }
    var words = [head];
    for (var j = fields.length; j < args.length; j++) words.push(args[j] >>> 0);
    return words;
  }

  /** Recover the packed arguments of a word. */
  function decode(entry, word) {
    var fields = entry.fields || [];
    var args = [];
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var value = (word >>> field.shift) & maskOf(field.bits);
      if (field.scale) value = value / field.scale;
      args.push(value);
    }
    return args;
  }

  function matchWord(word, chip) {
    var list = allCommands(chip);
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].op === word) return list[i];
    }
    for (i = 0; i < list.length; i++) {
      if ((word & list[i].mask) === (list[i].op & list[i].mask)) return list[i];
    }
    return null;
  }

  /** Resolve a token to a number, honouring a constant table when given one. */
  function toNum(token, values) {
    var text = String(token == null ? '' : token).trim();
    if (!text) return null;
    if (values) {
      var key = text.toUpperCase();
      if (values[key] !== undefined) return values[key] >>> 0;
    }
    var prim = PRIM[text.toUpperCase()];
    if (prim !== undefined) return prim >>> 0;
    var value = /^0x/i.test(text) ? parseInt(text, 16) : parseInt(text, 10);
    return isFinite(value) ? (value >>> 0) : null;
  }

  /** Render a value as its constant name when the table has one. */
  function formatArg(value, values) {
    if (values) {
      for (var key in values) {
        if (values[key] === value) return key;
      }
    }
    return String(value);
  }

  function hex32(value) {
    return '0x' + (value >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  /** Split `NAME(a, b)` or `NAME a b` into a name and its argument tokens. */
  function splitCommand(line) {
    var m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*([\s\S]*)$/.exec(line);
    if (!m) return null;
    var rest = m[2].trim();
    var args;
    if (rest.charAt(0) === '(') {
      var close = rest.lastIndexOf(')');
      args = rest.slice(1, close < 0 ? rest.length : close).split(/[\s,]+/).filter(Boolean);
    } else {
      args = rest.split(/[\s,]+/).filter(Boolean);
    }
    return { name: m[1], args: args };
  }

  /** Encode an editor buffer into one ordered word stream.
   *
   * The coprocessor FIFO takes `CMD_*` and display-list words in the same
   * stream, so the order the user typed is the order that is sent.
   */
  function parse(text, chip) {
    var words = [];
    var copro = 0;
    var dl = 0;
    var errors = [];
    String(text || '').split(/\r?\n/).forEach(function (raw, index) {
      var line = raw.replace(/;.*$/, '').trim();
      if (!line) return;
      var split = splitCommand(line);
      var entry = split ? findCommand(split.name, chip) : null;
      if (entry) {
        var args = split.args.map(function (token, argIndex) {
          var value = toNum(token, argEnum(entry, argIndex));
          if (value === null) errors.push('line ' + (index + 1) + ': "' + token + '" is not a number');
          return value || 0;
        });
        var encoded = encode(entry, args);
        for (var i = 0; i < encoded.length; i++) words.push(encoded[i]);
        if (entry.kind === 'copro') copro += encoded.length;
        else dl += encoded.length;
        return;
      }
      line.split(/[\s,]+/).filter(Boolean).forEach(function (token) {
        var value = toNum(token);
        if (value === null) {
          errors.push('line ' + (index + 1) + ': "' + token + '" is not a number');
          return;
        }
        words.push(value);
        if (value >= 0xFFFFFF00) copro++;
        else dl++;
      });
    });
    return { words: words, copro: copro, dl: dl, errors: errors };
  }

  /** Turn a word list back into editable command lines. */
  function disassemble(words, chip) {
    var lines = [];
    var i = 0;
    while (i < words.length) {
      var word = words[i] >>> 0;
      var entry = matchWord(word, chip);
      if (!entry) {
        lines.push(hex32(word));
        i++;
        continue;
      }
      var args = decode(entry, word);
      var extra = entry.args.length - (entry.fields || []).length;
      for (var k = 0; k < extra && i + 1 < words.length; k++) args.push(words[++i] >>> 0);
      var text = args.map(function (value, argIndex) {
        return formatArg(value, argEnum(entry, argIndex));
      }).join(', ');
      lines.push(entry.name + '(' + text + ')');
      i++;
    }
    return lines;
  }

  /** VERTEX2F with 1/16 pixel coordinates. */
  function v2f(x, y) {
    return (0x40000000 | (((x * 16) & 0x7FFF) << 15) | ((y * 16) & 0x7FFF)) >>> 0;
  }

  /** A filled rectangle covering the whole screen, used as a background. */
  function background(w, h, rgb) {
    return [
      [0x04000000 | rgb],
      [0x1F000000 | PRIM.RECTS],
      [v2f(0, 0)],
      [v2f(w - 1, h - 1)],
      [0x21000000],
    ];
  }

  // Ready-made scenes. Each entry is a list of [opcode, ...args] words.
  //
  // The emulator applies CLEAR at swap time rather than in list order, so a
  // CLEAR in a list that also draws wipes the drawing. Samples therefore paint
  // a background rectangle instead of clearing.
  function scene(body) {
    return [[0xFFFFFF00]].concat(body).concat([[0xFFFFFF01]]);
  }

  var SAMPLES = [
    {
      id: 'clear',
      name: 'Clear colour',
      build: function (w, h) {
        return scene(background(w, h, 0x204060));
      },
    },
    {
      id: 'primitives',
      name: 'Primitives',
      build: function (w, h) {
        return scene(background(w, h, 0x101820).concat([
          [0x04000000 | 0xFF4040],
          [0x1F000000 | PRIM.RECTS],
          [v2f(40, 40)],
          [v2f(160, 100)],
          [0x21000000],
          [0x0E000000 | 8],
          [0x04000000 | 0x40FF80],
          [0x1F000000 | PRIM.LINES],
          [v2f(40, 140)],
          [v2f(440, 240)],
          [0x21000000],
          [0x0D000000 | 64],
          [0x04000000 | 0x80C0FF],
          [0x1F000000 | PRIM.POINTS],
          [v2f(240, 140)],
          [0x21000000],
        ]));
      },
    },
    {
      id: 'widgets',
      name: 'Widgets',
      build: function (w, h) {
        return scene(background(w, h, 0x101820).concat([
          [0xFFFFFF2D, 80, 130, 60, 0, 30, 100],
          [0xFFFFFF14, 240, 130, 60, 0, 10, 8, 30, 0],
          [0xFFFFFF13, 400, 130, 60, 0, 4, 4, 30, 100],
        ]));
      },
    },
    {
      id: 'gradient',
      name: 'Gradient',
      build: function (w, h) {
        return scene([
          [0xFFFFFF0B, 0, 0, 0x0000FF, w, h, 0xFF0000],
        ]);
      },
    },
    {
      id: 'text',
      name: 'Text (needs a font)',
      build: function (w, h) {
        // ROM fonts are not populated in this emulator build, so upload a font
        // to RAM_G first (Assets card) and change the address below to match.
        return scene(background(w, h, 0x000000).concat([
          [0xFFFFFF3B, 1, 0x100000, 32],
          [0x04000000 | 0xFFFFFF],
          [0x2A000000, 20 * 16, 100 * 16, 1, 0],
          [0x6C6C6548], [0x0000006F],
        ]));
      },
    },
  ];

  global.EVE = {
    PRIM: PRIM,
    GEN: GEN,
    CHIP_GEN: CHIP_GEN,
    CHIP_ORDER: CHIP_ORDER,
    CHIP_PARTS: CHIP_PARTS,
    COPRO: COPRO,
    DL: DL,
    SAMPLES: SAMPLES,
    genOf: genOf,
    commands: commands,
    allCommands: allCommands,
    findCommand: findCommand,
    argEnum: argEnum,
    encode: encode,
    decode: decode,
    parse: parse,
    splitCommand: splitCommand,
    disassemble: disassemble,
    toNum: toNum,
    formatArg: formatArg,
    hex32: hex32,
    /** Pack a colour into the 24-bit RGB form EVE expects. */
    rgb: function (r, g, b) {
      return ((r & 0xFF) << 16) | ((g & 0xFF) << 8) | (b & 0xFF);
    },
    /** VERTEX2F with 1/16 pixel coordinates. */
    vertex2f: v2f,
  };
})(window);
