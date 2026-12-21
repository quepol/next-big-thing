// Run with node --test tests/yours.test.js. No network or real profile.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(__dirname + "/../site/yours.js", "utf8");

function fixture() {
  const values = new Map();
  const mock = {
    remote: {version: 1, bands: {}, rooms: ["club", "hall"]},
    writes: 0,
    status: 200
  };
  mock.open = () => {
    const context = vm.createContext({
      localStorage: {
        getItem: k => values.get(k) ?? null,
        setItem: (k,v) => values.set(k,v),
        removeItem: k => values.delete(k)
      },
      window: { addEventListener() {} },
      crypto: require("node:crypto"), TextEncoder, TextDecoder, atob, btoa,
      // Explicit load() drives the retry, including a reload before debounce.
      setTimeout() {}, clearTimeout() {},
      async fetch(url, init = {}) {
        if (init.method === "PUT") {
          mock.writes++;
          if (mock.onWrite) mock.onWrite();
          const status = mock.status;
          if (status !== 200) return {ok:false, status};
          mock.remote = JSON.parse(atob(JSON.parse(init.body).content));
          return {ok:true, status};
        }
        if (!mock.remote) return {status:404};
        const data = url.includes("api.github.com") ?
          {content:btoa(JSON.stringify(mock.remote)), sha:"test"} : structuredClone(mock.remote);
        return {ok:true, status:200, json:async () => data};
      }
    });
    return vm.runInContext(source + "\nYours", context);
  };
  return mock;
}

test("keyless edits survive reload and merge with changes from another device", async () => {
  const m = fixture();
  let y = m.open();
  await y.load();
  y.setBand("One", "follow");
  y.setBand("Two", "hide");
  y.setRooms(["hall"]);
  m.remote.rooms.push("opera");
  m.remote.bands.three = {artist:"Three", state:"follow"};
  y = m.open();
  await y.load();
  assert.equal(y.band("One"), "follow");
  assert.equal(y.band("Two"), "hide");
  assert.equal(y.band("Three"), "follow");
  assert.deepEqual([...y.rooms([])], ["hall","opera"]);
  assert.equal(m.writes, 0);
  await y.setKey("mock");
  assert.equal(m.remote.bands.two.state,"hide");
  assert.deepEqual(m.remote.rooms, ["hall","opera"]);
  assert.equal(m.remote.saved, undefined);
  await m.open().load();
  assert.equal(m.writes, 1);
});

test("navigation before debounce and failed writes retain changes and deletions", async () => {
  const m = fixture();
  let y = m.open();
  await y.setKey("mock");
  y.setBand("One","follow");
  y = m.open();
  await y.load();
  assert.equal(m.remote.bands.one.state,"follow");
  y.setBand("One",null);
  m.status = 503;
  await y.load();
  assert.equal(y.status,"error");
  y = m.open();
  assert.equal(y.band("One"),null);
  m.status = 200;
  await y.load();
  assert.equal(m.remote.bands.one,undefined);
});

test("conflict retries preserve remote changes and edits made during a write", async () => {
  const m = fixture();
  const y = m.open();
  await y.setKey("mock");
  y.setBand("A","follow");
  m.onWrite = () => {
    if (m.writes === 1) {
      m.remote.bands.b = {artist:"B",state:"hide"};
      m.status = 409;
    } else {
      m.status = 200;
      y.setBand("C","hide");
    }
  };
  await y.load();
  m.onWrite = null;
  await m.open().load();
  assert.deepEqual(Object.keys(m.remote.bands).sort(),["a","b","c"]);
});

test("turning off saved-show sync discards unsent publication requests", async () => {
  const m = fixture();
  const y = m.open();
  await y.setKey("mock");
  y.updateSaved({show:{artist:"One"}});
  y.stopSavedSync();
  y.setBand("One","follow");
  await m.open().load();
  assert.equal(m.remote.saved,undefined);
});


test("Undo preserves the original position of a followed room across reloads", async () => {
  const m = fixture();
  const y = m.open();
  await y.load();
  y.setRooms(["hall"]);
  y.setRooms(["club", "hall"]);
  const reopened = m.open();
  await reopened.load();
  assert.deepEqual([...reopened.rooms([])], ["club","hall"]);
});

test("a new remote profile cannot inherit cancelled saved shows", async () => {
  const m = fixture();
  const y = m.open();
  await y.setKey("mock");
  y.updateSaved({show:{artist:"One"}});
  y.stopSavedSync();
  m.remote = null;
  await y.load();
  assert.equal(m.remote.saved,undefined);
});
