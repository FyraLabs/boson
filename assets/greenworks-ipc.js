// Exposes the greenworks module to renderer processes

// Electron 14+ can't load Greenworks inside a renderer process, but some games
// (i.e Antimatter Dimensions) try to load it from there. So we keep it in the main process,
// and let renderer-hook.js call it over IPC

const CHANNEL = "boson:greenworks";

// Strip functions and circular references, as they can't be sent over IPC
function toCloneable(value, parents = []) {
    if (typeof value === "function") return undefined;
    if (value === null || typeof value !== "object") return value;
    if (ArrayBuffer.isView(value) || value instanceof Error) return value;
    if (parents.includes(value)) return undefined;

    parents = [...parents, value];
    if (Array.isArray(value)) {
        return value.map((item) => toCloneable(item, parents));
    }
    const result = {};
    for (const key of Object.keys(value)) {
        if (typeof value[key] !== "function") {
            result[key] = toCloneable(value[key], parents);
        }
    }
    return result;
}

// List everything in the module, so the renderer can recreate it
function describe(object) {
    const methods = [];
    const values = {};
    const children = {};
    for (const key of Object.keys(object)) {
        // skip event emitter internals
        if (key.startsWith("_events") || key === "_steam_events") {
            continue;
        }
        const value = object[key];
        if (typeof value === "function") {
            methods.push(key);
        } else if (value !== null && typeof value === "object") {
            children[key] = describe(value);
        } else {
            values[key] = value;
        }
    }
    return { methods, values, children };
}

function install(greenworks) {
    const { app, ipcMain } = require("electron");
    const listeners = new Set();

    const send = (contents, ...args) => {
        if (!contents.isDestroyed()) {
            contents.send(CHANNEL, ...args);
        }
    };

    ipcMain.on(`${CHANNEL}:describe`, (event) => {
        if (!listeners.has(event.sender)) {
            const contents = event.sender;
            listeners.add(contents);
            contents.once("destroyed", () => listeners.delete(contents));
        }
        event.returnValue = describe(greenworks);
    });

    ipcMain.on(`${CHANNEL}:call`, (event, keys, args) => {
        try {
            const method = keys[keys.length - 1];
            const owner = keys
                .slice(0, -1)
                .reduce((object, key) => object[key], greenworks);
            const callArgs = args.map((arg) =>
                "callback" in arg
                    ? (...results) =>
                          send(
                              event.sender,
                              "callback",
                              arg.callback,
                              results.map((r) => toCloneable(r)),
                          )
                    : arg.value,
            );
            event.returnValue = {
                value: toCloneable(owner[method](...callArgs)),
            };
        } catch (e) {
            event.returnValue = { error: String((e && e.message) || e) };
        }
    });

    // Forward Steam events to the renderers
    const emit = greenworks.emit;
    greenworks.emit = function (name, ...args) {
        for (const contents of listeners) {
            send(
                contents,
                "event",
                name,
                args.map((arg) => toCloneable(arg)),
            );
        }
        return emit.call(this, name, ...args);
    };

    const preload = __dirname + "/renderer-hook.js";
    app.on("session-created", (session) => {
        if (session.registerPreloadScript) {
            session.registerPreloadScript({ type: "frame", filePath: preload });
        } else {
            session.setPreloads([...session.getPreloads(), preload]);
        }
    });
}

module.exports = { install };
