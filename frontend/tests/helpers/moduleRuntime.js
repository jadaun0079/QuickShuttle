import fs from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';

export function loadModule(relative, imports = {}) {
  const filename = new URL(`../../src/pages/admin/schedules/${relative}`, import.meta.url);
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader: 'jsx', format: 'cjs', jsx: 'automatic' });
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, Intl, Date, console, require(name) {
    if (!(name in imports)) throw new Error(`Missing test import: ${name}`);
    return imports[name];
  } });
  return module.exports;
}

export function hookRuntime() {
  const slots = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
      return [slots[slot], (value) => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
    },
    useRef(initial) { const slot = cursor++; return slots[slot] ||= { current: initial }; },
    useCallback(callback) { cursor++; return callback; },
    useMemo(work) { cursor++; return work(); },
    useEffect() { cursor++; },
  };
  return { react, render(work) { cursor = 0; return work(); } };
}
