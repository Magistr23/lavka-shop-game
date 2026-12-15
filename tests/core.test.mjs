import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  buy,
  changePrice,
  settleDay,
  closeDay,
  resetLearning,
  toggleLearning,
  upgrade,
  recommendation,
  PRODUCTS,
  INITIAL_CASH,
  inventoryValue,
  totalStock,
  exportSave,
  importSave,
  validateGame,
  demandFactor,
  marketDemand,
} from "../dist/core.js";
const zero = Object.fromEntries(PRODUCTS.map((p) => [p.id, 0]));

test("new game has independent known balances and no stock", () => {
  const s = createGame();
  assert.equal(s.cash, 300000);
  assert.equal(s.day, 1);
  assert.equal(totalStock(s), 0);
  assert.equal(inventoryValue(s), 0);
  validateGame(s);
});
test("purchase uses integer cents; original state is immutable", () => {
  const s = createGame(),
    n = buy(s, { bread: 2, milk: 3 });
  assert.equal(n.cash, 276500);
  assert.equal(inventoryValue(n), 23500);
  assert.equal(n.totalProfit, 0);
  assert.equal(s.cash, 300000);
  assert.equal(totalStock(s), 0);
  assert.deepEqual(n.inventory.bread, [{ qty: 2, cost: 3500, expires: 1 }]);
});
test("whole cart fails atomically on budget, capacity and invalid quantities", () => {
  const s = createGame(),
    raw = JSON.stringify(s);
  for (const cart of [
    { milk: 70 },
    { water: 71 },
    { bread: -1 },
    { bread: 1.1 },
    { bread: NaN },
    { bread: Infinity },
    { unknown: 1 },
    {},
    [],
  ])
    assert.throws(() => buy(s, cart));
  assert.equal(JSON.stringify(s), raw);
  assert.equal(totalStock(buy(s, { water: 70 })), 70);
});
test("prices reject zero, fractions, NaN and over-limit, accept exact boundaries", () => {
  const s = createGame();
  for (const p of [0, -1, 100.5, NaN, Infinity, 26001])
    assert.throws(() => changePrice(s, "bread", p));
  assert.equal(changePrice(s, "bread", 100).prices.bread, 100);
  assert.equal(changePrice(s, "bread", 26000).prices.bread, 26000);
});
test("exact accounting: sales, COGS, spoiled bread, rent and balance", () => {
  const s = buy(createGame(), { bread: 5, milk: 4 });
  const n = settleDay(s, { ...zero, bread: 3, milk: 2 });
  const r = n.history[0];
  assert.equal(r.revenue, 37300);
  assert.equal(r.cogs, 21500);
  assert.equal(r.spoilage, 7000);
  assert.equal(r.rent, 12000);
  assert.equal(r.profit, -3200);
  assert.equal(n.cash, 285800);
  assert.equal(inventoryValue(n), 11000);
  assert.equal(n.cash + inventoryValue(n), INITIAL_CASH - 3200);
  assert.equal(n.inventory.bread.length, 0);
  assert.equal(n.inventory.milk[0].qty, 2);
  assert.equal(n.day, 2);
});
test("milk survives first day and expires on second, FIFO uses earlier batch first", () => {
  let s = buy(createGame(), { milk: 2 });
  s = settleDay(s, zero);
  s = buy(s, { milk: 3 });
  const n = settleDay(s, { ...zero, milk: 1 });
  assert.equal(n.history.at(-1).spoilage, 5500);
  assert.deepEqual(n.inventory.milk, [{ qty: 3, cost: 5500, expires: 3 }]);
});
test("lost demand is tracked even with empty shelves; adaptation uses full observed demand", () => {
  const s = createGame();
  const n = settleDay(s, { ...zero, bread: 12 });
  const r = n.history[0].items[0];
  assert.equal(r.sold, 0);
  assert.equal(r.lost, 12);
  const factor = demandFactor(s, PRODUCTS[0]);
  const expected =
    Math.round(
      (9 + 0.25 * (Math.max(0.5, Math.min(60, 12 / factor)) - 9)) * 10000,
    ) / 10000;
  assert.equal(r.after, expected);
  assert.notEqual(r.after, 9);
  assert.equal(n.learning.updates, 1);
});
test("independent known EMA and clamping examples: ordinary day factor one", () => {
  // Fixed initial seed/day is cloudy, weekday, no fair; bread reference price => factor 1.
  const s = createGame();
  assert.equal(demandFactor(s, PRODUCTS[0]), 1);
  assert.equal(
    settleDay(s, { ...zero, bread: 13 }).learning.estimates.bread,
    10,
  );
  assert.equal(
    settleDay(s, { ...zero, bread: 0 }).learning.estimates.bread,
    6.875,
  );
  assert.equal(
    settleDay(s, { ...zero, bread: 10000 }).learning.estimates.bread,
    21.75,
  );
  const r = recommendation(s);
  assert.deepEqual(r.order, {
    bread: 11,
    milk: 7,
    apple: 7,
    coffee: 4,
    water: 10,
    cookie: 6,
  });
  assert.equal(r.cost, 191000);
});

test("day limits, malformed demand and maximum expansion are enforced", () => {
  const s = createGame();
  for (const demand of [
    null,
    {},
    { ...zero, bread: -1 },
    { ...zero, water: 1.5 },
    { ...zero, apple: 10001 },
  ])
    assert.throws(() => settleDay(s, demand));
  const last = { ...s, day: 10000 };
  assert.throws(() => closeDay(last));
  const rich = { ...s, cash: 10300000, totalProfit: 10000000 };
  const chain = upgrade(upgrade(upgrade(rich)));
  assert.equal(chain.level, 3);
  assert.equal(chain.invested, 1640000);
  assert.equal(chain.cash, 8660000);
  assert.throws(() => upgrade(chain));
});
test("frozen adaptation stays fixed and reset affects neither economy nor history", () => {
  let s = closeDay(buy(createGame(), { bread: 5 }));
  const cash = s.cash,
    history = structuredClone(s.history);
  const reset = resetLearning(s);
  assert.equal(reset.learning.estimates.bread, 9);
  assert.equal(reset.learning.updates, 0);
  assert.equal(reset.learning.resets, 1);
  assert.equal(reset.cash, cash);
  assert.deepEqual(reset.history, history);
  const frozen = toggleLearning(s, false);
  const n = closeDay(frozen);
  assert.deepEqual(n.learning.estimates, frozen.learning.estimates);
});
test("market is reproducible and high price reduces demand", () => {
  const a = createGame(123),
    b = createGame(123);
  assert.deepEqual(marketDemand(a), marketDemand(b));
  const high = changePrice(a, "water", 18000);
  assert.ok(marketDemand(high).water < marketDemand(a).water);
});
test("recommendation fits both budget and room and reserves rent", () => {
  for (let i = 0, s = createGame(); i < 15; i++) {
    const r = recommendation(s);
    assert.ok(r.cost <= Math.max(0, s.cash - 12000));
    assert.ok(
      totalStock(s) + Object.values(r.order).reduce((a, b) => a + b, 0) <= 70,
    );
    if (r.cost) s = buy(s, r.order);
    s = closeDay(s);
    validateGame(s);
    if (s.status === "bankrupt") break;
  }
});
test("upgrade charges capital separately and preserves balance and inventory", () => {
  const s = createGame(),
    n = upgrade(s);
  assert.equal(n.cash, 60000);
  assert.equal(n.invested, 240000);
  assert.equal(n.totalProfit, 0);
  assert.equal(n.level, 1);
  assert.throws(() => upgrade(n));
});
test("bankruptcy prevents new trades, zero-stock day still charges rent", () => {
  let s = createGame();
  for (let i = 0; i < 26; i++) s = settleDay(s, zero);
  assert.equal(s.cash, -12000);
  assert.equal(s.status, "bankrupt");
  assert.throws(() => buy(s, { water: 1 }));
  assert.throws(() => closeDay(s));
});
test("export/import is exact; invalid JSON, schema, balance, quantities and oversized files fail", () => {
  const s = closeDay(buy(createGame(), { water: 5 }));
  assert.deepEqual(importSave(exportSave(s)), s);
  for (const text of [
    "oops",
    "{}",
    exportSave(s).replace('"version": 1', '"version": 999'),
    " ".repeat(262145),
  ])
    assert.throws(() => importSave(text));
  for (const mutate of [
    (s) => s.cash++,
    (s) => (s.learning.estimates.bread = Infinity),
    (s) => (s.day = -1),
    (s) => (s.inventory.water = [{ qty: -1, cost: 2000, expires: 2 }]),
  ]) {
    const n = structuredClone(s);
    mutate(n);
    assert.throws(() => validateGame(n));
  }
});
test("a 100-day simulation keeps the ledger balanced and bounded history", () => {
  let s = createGame(88);
  for (let i = 0; i < 100; i++) {
    const r = recommendation(s);
    if (r.cost) s = buy(s, r.order);
    s = closeDay(s);
    validateGame(s);
    if (s.status === "bankrupt") break;
  }
  assert.ok(s.day > 60);
  assert.equal(s.history.length, 60);
  assert.equal(
    s.cash + inventoryValue(s) + s.invested,
    INITIAL_CASH + s.totalProfit,
  );
});
test("import validates report metadata and independent line totals", () => {
  const s = closeDay(buy(createGame(), { bread: 3 }));
  for (const change of [
    (s) => (s.history[0].adapted = "yes"),
    (s) => (s.history[0].level = 10),
    (s) => (s.history[0].items[0].after = 61),
    (s) => s.history[0].sold++,
  ]) {
    const invalid = structuredClone(s);
    change(invalid);
    assert.throws(() =>
      importSave(
        JSON.stringify({ format: "lavka-save", version: 1, game: invalid }),
      ),
    );
  }
});
