"use strict";

/**
 * The code step's JavaScript executor: a `node:vm` context with a timeout.
 *
 * Node's own documentation is clear that a vm context is not a security
 * boundary — it is a module-loading convenience. The boundary is the
 * container this process runs in: no network route (compose network
 * `internal`), read-only root filesystem, `cap_drop: ALL`, memory / cpu /
 * pid caps. This module is kept separate from the server so the executor can
 * be imported without opening a port.
 */

const vm = require("node:vm");

/**
 * @param {string} code     the body of a function; `input` is in scope, `return` is the output
 * @param {object} input    what the previous step produced
 * @param {number} timeout  milliseconds; the vm kills a runaway script
 * @returns {{success: boolean, data?: unknown, error?: string}}
 */
function execute(code, input, timeout) {
  const sandbox = {
    input,
    // A real console would let a script write into the service's stdout; the
    // step's contract is its return value, not its logs.
    console: { log() {}, warn() {}, error() {} },
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURI,
    decodeURI,
    encodeURIComponent,
    decodeURIComponent,
    __result__: null,
    __error__: null,
  };

  const context = vm.createContext(sandbox);

  const wrappedCode = `
try {
  __result__ = (function() {
    ${code}
  })();
} catch (e) {
  __error__ = e && e.message ? e.message : String(e);
}
`;

  try {
    const script = new vm.Script(wrappedCode, { timeout });
    script.runInContext(context, { timeout });

    if (context.__error__) {
      return { success: false, error: context.__error__ };
    }

    return { success: true, data: context.__result__ };
  } catch (e) {
    return {
      success: false,
      error: e && e.message ? e.message : "Execution timed out or failed",
    };
  }
}

module.exports = { execute };
