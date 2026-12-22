// Hook to register the greenworks module in renderer processes, see greenworks-ipc.js

// This gets loaded before the game's own preload script

(() => {
    let Module;
    try {
        Module = require("module");
    } catch (e) {
        // Sandboxed renderer, the game can't load Greenworks from here anyway
        return;
    }
    if (typeof Module._load !== "function") return;

    const { ipcRenderer } = require("electron");
    const { EventEmitter } = require("events");
    const CHANNEL = "boson:greenworks";

    const isGreenworks = (request) =>
        request === "greenworks" || request.includes("greenworks/greenworks");

    // Buffers get turned into Uint8Array when sent over IPC, so turn them back
    const restoreBuffers = (value) => {
        if (value instanceof Uint8Array) {
            return Buffer.from(
                value.buffer,
                value.byteOffset,
                value.byteLength,
            );
        }
        if (Array.isArray(value)) return value.map(restoreBuffers);
        if (
            value !== null &&
            typeof value === "object" &&
            !(value instanceof Error)
        ) {
            for (const key of Object.keys(value)) {
                value[key] = restoreBuffers(value[key]);
            }
        }
        return value;
    };

    const callbacks = new Map();
    let nextCallback = 0;

    const call = (keys, args) => {
        // Callbacks are always in this order: success, error, progress
        // Only the progress callback can be called multiple times
        const ids = [];
        const wrapped = args.map((arg) => {
            if (typeof arg !== "function") return { value: arg };
            const id = nextCallback++;
            const isProgress = ids.length >= 2;
            ids.push(id);
            callbacks.set(id, (...results) => {
                if (!isProgress) {
                    ids.forEach((other) => callbacks.delete(other));
                }
                arg(...results);
            });
            return { callback: id };
        });
        const result = ipcRenderer.sendSync(`${CHANNEL}:call`, keys, wrapped);
        if (result.error !== undefined) {
            ids.forEach((id) => callbacks.delete(id));
            throw new Error(result.error);
        }
        return restoreBuffers(result.value);
    };

    const build = (target, description, keys) => {
        Object.assign(target, description.values);
        for (const name of description.methods) {
            // Event listeners are handled in the renderer
            if (keys.length === 0 && name in EventEmitter.prototype) {
                continue;
            }
            target[name] = (...args) => call([...keys, name], args);
        }
        for (const [name, child] of Object.entries(description.children)) {
            target[name] = build({}, child, [...keys, name]);
        }
        return target;
    };

    let greenworks;
    const getGreenworks = () => {
        if (greenworks === undefined) {
            const description = ipcRenderer.sendSync(`${CHANNEL}:describe`);
            greenworks = build(new EventEmitter(), description, []);
            ipcRenderer.on(CHANNEL, (_event, type, id, args) => {
                args = restoreBuffers(args);
                if (type === "event") {
                    greenworks.emit(id, ...args);
                } else if (callbacks.has(id)) {
                    callbacks.get(id)(...args);
                }
            });
        }
        return greenworks;
    };

    const load = Module._load;
    Module._load = function (request, ...rest) {
        if (isGreenworks(request)) {
            return getGreenworks();
        }
        return load.call(this, request, ...rest);
    };
})();
