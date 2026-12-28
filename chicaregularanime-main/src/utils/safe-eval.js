"use strict";

/**
 * Evaluador seguro para expresiones de SOLO DATOS que llegan desde HTML remoto.
 *
 * `vm.runInNewContext` y `eval` NO son un sandbox en Node.js: un contenido
 * malicioso puede escapar del contexto y ejecutar comandos en el servidor.
 * Este módulo nunca ejecuta código. Solo acepta:
 *   - objetos, arreglos, cadenas, números, true/false/null/undefined y `void 0`
 *   - concatenación con `+` entre cadenas/números
 *   - llamadas `.slice(n)`, `.substring(n)` y `.substr(n)` sobre cadenas
 *   - paréntesis para agrupar
 * Cualquier otra construcción (funciones, propiedades, llamadas arbitrarias,
 * identificadores libres, etc.) se rechaza.
 */

const MAX_SOURCE_LENGTH = 2 * 1024 * 1024; // 2 MB
const MAX_DEPTH = 64;
const STRING_METHODS = new Set(["slice", "substring", "substr"]);
const SIMPLE_ESCAPES = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" };

const IDENTIFIER_RE = /[A-Za-z_$][A-Za-z0-9_$]*/y;
const NUMBER_RE = /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function fail(message, index) {
  throw new SyntaxError(`${message} (posición ${index})`);
}

function isPrimitiveForConcat(value) {
  return typeof value === "string" || typeof value === "number";
}

function createParser(source) {
  let pos = 0;

  function skipWhitespace() {
    while (pos < source.length && /\s/.test(source[pos])) {
      pos += 1;
    }
  }

  function peek() {
    skipWhitespace();
    return source[pos];
  }

  function expect(char) {
    if (peek() !== char) {
      fail(`Se esperaba '${char}'`, pos);
    }
    pos += 1;
  }

  function readIdentifier() {
    skipWhitespace();
    IDENTIFIER_RE.lastIndex = pos;
    const match = IDENTIFIER_RE.exec(source);
    if (!match) {
      return null;
    }
    pos = IDENTIFIER_RE.lastIndex;
    return match[0];
  }

  function readNumber() {
    skipWhitespace();
    NUMBER_RE.lastIndex = pos;
    const match = NUMBER_RE.exec(source);
    if (!match) {
      return null;
    }
    pos = NUMBER_RE.lastIndex;
    return Number(match[0]);
  }

  function readUnicodeEscape() {
    const braced = /^\{([0-9a-fA-F]{1,6})\}/.exec(source.slice(pos, pos + 10));
    if (braced) {
      pos += braced[0].length;
      return String.fromCodePoint(parseInt(braced[1], 16));
    }
    const hex = source.slice(pos, pos + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
      fail("Escape unicode inválido", pos);
    }
    pos += 4;
    return String.fromCharCode(parseInt(hex, 16));
  }

  function readString() {
    const quote = source[pos];
    pos += 1;
    let out = "";

    while (pos < source.length) {
      const ch = source[pos];

      if (ch === quote) {
        pos += 1;
        return out;
      }

      if (quote === "`" && ch === "$" && source[pos + 1] === "{") {
        fail("Las plantillas con expresiones no están permitidas", pos);
      }

      if (ch === "\n" && quote !== "`") {
        fail("Salto de línea dentro de una cadena", pos);
      }

      if (ch === "\\") {
        const next = source[pos + 1];
        pos += 2;
        if (next === undefined) {
          break;
        }
        if (next === "x") {
          const hex = source.slice(pos, pos + 2);
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
            fail("Escape hexadecimal inválido", pos);
          }
          out += String.fromCharCode(parseInt(hex, 16));
          pos += 2;
        } else if (next === "u") {
          out += readUnicodeEscape();
        } else if (next === "\r" || next === "\n") {
          // Continuación de línea: se ignora
          if (next === "\r" && source[pos] === "\n") {
            pos += 1;
          }
        } else {
          out += Object.prototype.hasOwnProperty.call(SIMPLE_ESCAPES, next) ? SIMPLE_ESCAPES[next] : next;
        }
        continue;
      }

      out += ch;
      pos += 1;
    }

    fail("Cadena sin cerrar", pos);
    return out;
  }

  function parseObject(depth) {
    expect("{");
    const result = {};

    while (peek() !== "}") {
      let key;
      const ch = peek();
      if (ch === '"' || ch === "'") {
        key = readString();
      } else {
        const num = readNumber();
        key = num !== null ? String(num) : readIdentifier();
      }

      if (typeof key !== "string") {
        fail("Clave de objeto no válida", pos);
      }

      expect(":");
      const value = parseAdditive(depth + 1);
      // defineProperty evita que claves como "__proto__" alteren el prototipo
      Object.defineProperty(result, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });

      if (peek() === ",") {
        pos += 1;
        continue;
      }
      if (peek() !== "}") {
        fail("Se esperaba ',' o '}'", pos);
      }
    }

    expect("}");
    return result;
  }

  function parseArray(depth) {
    expect("[");
    const result = [];

    while (peek() !== "]") {
      result.push(parseAdditive(depth + 1));

      if (peek() === ",") {
        pos += 1;
        continue;
      }
      if (peek() !== "]") {
        fail("Se esperaba ',' o ']'", pos);
      }
    }

    expect("]");
    return result;
  }

  function parsePrimary(depth) {
    if (depth > MAX_DEPTH) {
      fail("Expresión demasiado anidada", pos);
    }

    const ch = peek();
    if (ch === undefined) {
      fail("Expresión incompleta", pos);
    }

    if (ch === "(") {
      pos += 1;
      const value = parseAdditive(depth + 1);
      expect(")");
      return value;
    }
    if (ch === "{") {
      return parseObject(depth);
    }
    if (ch === "[") {
      return parseArray(depth);
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      return readString();
    }

    const num = readNumber();
    if (num !== null) {
      return num;
    }

    const start = pos;
    const id = readIdentifier();
    switch (id) {
      case "true":
        return true;
      case "false":
        return false;
      case "null":
        return null;
      case "undefined":
        return undefined;
      default:
        return fail(`Construcción no permitida: ${id || ch}`, start);
    }
  }

  function applyStringMethod(value, method, args, index) {
    if (typeof value !== "string" || !STRING_METHODS.has(method)) {
      fail(`Llamada no permitida: .${method}()`, index);
    }
    if (args.length < 1 || args.length > 2 || !args.every((arg) => typeof arg === "number")) {
      fail(`Argumentos no válidos para .${method}()`, index);
    }
    return value[method](...args);
  }

  function parsePostfix(depth) {
    let value = parsePrimary(depth);

    while (peek() === ".") {
      const callStart = pos;
      pos += 1;
      const method = readIdentifier();
      if (!method || peek() !== "(") {
        fail("Acceso a propiedad no permitido", callStart);
      }
      pos += 1; // "("

      const args = [];
      if (peek() !== ")") {
        args.push(parseAdditive(depth + 1));
        while (peek() === ",") {
          pos += 1;
          args.push(parseAdditive(depth + 1));
        }
      }
      expect(")");

      value = applyStringMethod(value, method, args, callStart);
    }

    return value;
  }

  function parseUnary(depth) {
    const ch = peek();

    if (ch === "-" || ch === "+") {
      pos += 1;
      const operand = parseUnary(depth + 1);
      if (typeof operand !== "number") {
        fail("Operador unario solo válido con números", pos);
      }
      return ch === "-" ? -operand : operand;
    }

    const save = pos;
    if (readIdentifier() === "void") {
      parseUnary(depth + 1);
      return undefined;
    }
    pos = save;

    return parsePostfix(depth);
  }

  function parseAdditive(depth) {
    let left = parseUnary(depth);

    while (peek() === "+") {
      pos += 1;
      const right = parseUnary(depth);
      if (!isPrimitiveForConcat(left) || !isPrimitiveForConcat(right)) {
        fail("Solo se permite sumar cadenas y números", pos);
      }
      left = typeof left === "string" || typeof right === "string" ? `${left}${right}` : left + right;
    }

    return left;
  }

  function parseTop() {
    const value = parseAdditive(0);
    if (peek() === ";") {
      pos += 1;
    }
    if (peek() !== undefined) {
      fail("Contenido inesperado al final de la expresión", pos);
    }
    return value;
  }

  return parseTop();
}

/**
 * Evalúa una expresión de datos. Lanza SyntaxError si contiene algo no permitido.
 * @param {string} source
 * @returns {*}
 */
function evaluateData(source) {
  if (typeof source !== "string" || source.length === 0 || source.length > MAX_SOURCE_LENGTH) {
    throw new SyntaxError("Expresión vacía, inválida o demasiado grande");
  }
  return createParser(source);
}

/**
 * Igual que evaluateData, pero devuelve null en vez de lanzar error.
 * @param {string} source
 * @returns {*|null}
 */
function tryEvaluateData(source) {
  try {
    return evaluateData(source);
  } catch (_error) {
    return null;
  }
}

module.exports = { evaluateData, tryEvaluateData };
