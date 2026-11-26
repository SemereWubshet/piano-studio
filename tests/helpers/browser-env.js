/**
 * Minimal in-memory browser globals shim for Node unit tests.
 * Keeps real app modules runnable under node:test without external DOM packages.
 */

export function createMemoryStorage() {
    const store = new Map();
    return {
        get length() {
            return store.size;
        },
        key(index) {
            return Array.from(store.keys())[index] ?? null;
        },
        getItem(key) {
            return store.has(String(key)) ? store.get(String(key)) : null;
        },
        setItem(key, value) {
            store.set(String(key), String(value));
        },
        removeItem(key) {
            store.delete(String(key));
        },
        clear() {
            store.clear();
        }
    };
}

export function createFakeElement(tagName = 'div') {
    const classes = new Set();
    const attrs = new Map();
    return {
        tagName: String(tagName).toUpperCase(),
        textContent: '',
        innerHTML: '',
        value: '',
        dataset: {},
        style: {},
        children: [],
        classList: {
            add: (...cls) => cls.forEach(c => classes.add(c)),
            remove: (...cls) => cls.forEach(c => classes.delete(c)),
            contains: (c) => classes.has(c),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (classes.has(c)) { classes.delete(c); return false; }
                    classes.add(c); return true;
                }
                if (force) classes.add(c); else classes.delete(c);
                return Boolean(force);
            }
        },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        addEventListener() {},
        removeEventListener() {},
        appendChild(child) { this.children.push(child); return child; },
        insertBefore(child) { this.children.unshift(child); return child; },
        querySelector() { return null; },
        querySelectorAll() { return []; }
    };
}

export function installBrowserEnv() {
    const elementsById = new Map();
    const elementsBySelector = new Map();
    const storage = createMemoryStorage();

    globalThis.localStorage = storage;
    globalThis.window = {
        addEventListener() {},
        removeEventListener() {}
    };
    globalThis.document = {
        body: createFakeElement('body'),
        getElementById(id) {
            return elementsById.get(id) ?? null;
        },
        querySelector(sel) {
            return elementsBySelector.get(sel) ?? null;
        },
        querySelectorAll(sel) {
            const el = elementsBySelector.get(sel);
            return el ? [el] : [];
        },
        createElement(tag) {
            return createFakeElement(tag);
        },
        addEventListener() {},
        removeEventListener() {}
    };

    return {
        storage,
        setElementById(id, el) {
            elementsById.set(id, el);
            return el;
        },
        setElementBySelector(sel, el) {
            elementsBySelector.set(sel, el);
            return el;
        },
        reset() {
            storage.clear();
            elementsById.clear();
            elementsBySelector.clear();
        }
    };
}
