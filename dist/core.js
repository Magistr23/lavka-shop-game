/** Pure game rules. No DOM, storage, network or wall-clock dependencies. */
export const SCHEMA = 1;
export const INITIAL_CASH = 300000;
export const ALPHA = 0.25;
export const PRODUCTS = Object.freeze([
  {
    id: "bread",
    name: "Свежий хлеб",
    unit: "бух.",
    cost: 3500,
    reference: 6500,
    prior: 9,
    trueBase: 12,
    elasticity: 1.15,
    life: 1,
    color: "sand",
    icon: "bread",
  },
  {
    id: "milk",
    name: "Молоко",
    unit: "шт.",
    cost: 5500,
    reference: 8900,
    prior: 6,
    trueBase: 8,
    elasticity: 1.05,
    life: 2,
    color: "blue",
    icon: "milk",
  },
  {
    id: "apple",
    name: "Яблоки",
    unit: "кг",
    cost: 7000,
    reference: 11900,
    prior: 6,
    trueBase: 7,
    elasticity: 0.9,
    life: 4,
    color: "green",
    icon: "apple",
  },
  {
    id: "coffee",
    name: "Кофе с собой",
    unit: "шт.",
    cost: 4500,
    reference: 11000,
    prior: 3,
    trueBase: 5,
    elasticity: 1.4,
    life: 30,
    color: "peach",
    icon: "coffee",
  },
  {
    id: "water",
    name: "Вода",
    unit: "бут.",
    cost: 2000,
    reference: 4500,
    prior: 8,
    trueBase: 10,
    elasticity: 1.0,
    life: 90,
    color: "sky",
    icon: "water",
  },
  {
    id: "cookie",
    name: "Печенье",
    unit: "уп.",
    cost: 4500,
    reference: 7900,
    prior: 5,
    trueBase: 6,
    elasticity: 1.2,
    life: 14,
    color: "lavender",
    icon: "cookie",
  },
]);
export const LEVELS = Object.freeze([
  {
    name: "Киоск",
    capacity: 70,
    rent: 12000,
    multiplier: 1,
    upgrade: 0,
    shops: 1,
  },
  {
    name: "Мини-маркет",
    capacity: 120,
    rent: 18000,
    multiplier: 1.5,
    upgrade: 240000,
    shops: 1,
  },
  {
    name: "Магазин у дома",
    capacity: 200,
    rent: 28000,
    multiplier: 2.2,
    upgrade: 500000,
    shops: 1,
  },
  {
    name: "Торговая сеть",
    capacity: 360,
    rent: 48000,
    multiplier: 3.8,
    upgrade: 900000,
    shops: 3,
  },
]);
export class RuleError extends Error {
  constructor(message) {
    super(message);
    this.name = "RuleError";
  }
}
const requireRule = (ok, message) => {
  if (!ok) throw new RuleError(message);
};
const finite = (n) => typeof n === "number" && Number.isFinite(n);
const integer = (n) => Number.isSafeInteger(n);
const clone = (x) => structuredClone(x);
const round = (n) => Math.round(n * 10000) / 10000;
export const stock = (state, id) =>
  state.inventory[id].reduce((n, batch) => n + batch.qty, 0);
export const totalStock = (state) =>
  PRODUCTS.reduce((n, p) => n + stock(state, p.id), 0);
export const inventoryValue = (state) =>
  PRODUCTS.reduce(
    (n, p) => n + state.inventory[p.id].reduce((a, b) => a + b.qty * b.cost, 0),
    0,
  );

export function createGame(seed = 20261215) {
  return {
    schema: SCHEMA,
    seed,
    day: 1,
    level: 0,
    cash: INITIAL_CASH,
    invested: 0,
    totalProfit: 0,
    totalRevenue: 0,
    totalSold: 0,
    totalLost: 0,
    status: "playing",
    prices: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.reference])),
    inventory: Object.fromEntries(PRODUCTS.map((p) => [p.id, []])),
    learning: {
      enabled: true,
      updates: 0,
      resets: 0,
      estimates: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.prior])),
    },
    history: [],
  };
}

export function validateGame(s) {
  requireRule(
    s && typeof s === "object" && s.schema === SCHEMA,
    "Неподдерживаемая версия сохранения.",
  );
  requireRule(
    integer(s.seed) && s.seed >= 0 && s.seed <= 2147483647,
    "Неверный seed рынка.",
  );
  requireRule(
    integer(s.day) && s.day >= 1 && s.day <= 10000,
    "Неверный игровой день.",
  );
  requireRule(
    integer(s.level) && s.level >= 0 && s.level < LEVELS.length,
    "Неверный уровень магазина.",
  );
  requireRule(
    ["playing", "bankrupt"].includes(s.status),
    "Неверное состояние игры.",
  );
  for (const k of [
    "cash",
    "invested",
    "totalProfit",
    "totalRevenue",
    "totalSold",
    "totalLost",
  ]) {
    requireRule(
      integer(s[k]) && Math.abs(s[k]) <= 1e12,
      `Некорректное поле: ${k}.`,
    );
  }
  requireRule(
    s.invested >= 0 &&
      s.totalRevenue >= 0 &&
      s.totalSold >= 0 &&
      s.totalLost >= 0,
    "Отрицательные итоги игры.",
  );
  requireRule(
    (s.cash >= 0 && s.status === "playing") ||
      (s.cash < 0 && s.status === "bankrupt"),
    "Статус не соответствует балансу.",
  );
  requireRule(
    s.learning &&
      typeof s.learning.enabled === "boolean" &&
      integer(s.learning.updates) &&
      s.learning.updates >= 0 &&
      integer(s.learning.resets) &&
      s.learning.resets >= 0,
    "Повреждены параметры адаптации.",
  );
  requireRule(
    s.prices && s.inventory && s.learning.estimates,
    "Отсутствуют товары или параметры модели.",
  );
  for (const p of PRODUCTS) {
    requireRule(
      integer(s.prices[p.id]) &&
        s.prices[p.id] >= 100 &&
        s.prices[p.id] <= p.reference * 4,
      `Неверная цена: ${p.name}.`,
    );
    requireRule(
      finite(s.learning.estimates[p.id]) &&
        s.learning.estimates[p.id] >= 0.5 &&
        s.learning.estimates[p.id] <= 60,
      "Неверный прогноз спроса.",
    );
    const batches = s.inventory[p.id];
    requireRule(
      Array.isArray(batches) && batches.length <= 120,
      "Некорректные партии товара.",
    );
    let prev = 0;
    for (const b of batches) {
      requireRule(
        b && integer(b.qty) && b.qty > 0 && b.qty <= LEVELS[s.level].capacity,
        "Некорректное количество товара.",
      );
      requireRule(
        integer(b.cost) && b.cost === p.cost,
        "Неизвестная закупочная цена.",
      );
      requireRule(
        integer(b.expires) &&
          b.expires >= s.day &&
          b.expires >= prev &&
          b.expires <= s.day + p.life - 1,
        "Неверный срок хранения.",
      );
      prev = b.expires;
    }
  }
  requireRule(
    totalStock(s) <= LEVELS[s.level].capacity,
    "Превышена вместимость магазина.",
  );
  requireRule(
    s.cash + inventoryValue(s) + s.invested === INITIAL_CASH + s.totalProfit,
    "Баланс сохранения не сходится.",
  );
  requireRule(
    Array.isArray(s.history) && s.history.length <= 60,
    "История слишком велика.",
  );
  let prevDay = 0;
  for (const r of s.history) {
    requireRule(
      r && integer(r.day) && r.day > prevDay && r.day < s.day,
      "Нарушен порядок истории.",
    );
    prevDay = r.day;
    requireRule(
      integer(r.level) &&
        r.level >= 0 &&
        r.level < LEVELS.length &&
        typeof r.adapted === "boolean",
      "Повреждены параметры отчёта.",
    );
    for (const k of [
      "revenue",
      "cogs",
      "spoilage",
      "rent",
      "profit",
      "sold",
      "lost",
      "cashAfter",
    ])
      requireRule(
        integer(r[k]) && Math.abs(r[k]) <= 1e12,
        "Повреждён итог дня.",
      );
    requireRule(
      r.revenue >= 0 &&
        r.cogs >= 0 &&
        r.spoilage >= 0 &&
        r.rent >= 0 &&
        r.sold >= 0 &&
        r.lost >= 0 &&
        r.profit === r.revenue - r.cogs - r.spoilage - r.rent,
      "Итог дня не сходится.",
    );
    requireRule(
      Array.isArray(r.items) && r.items.length === PRODUCTS.length,
      "Повреждён список продаж.",
    );
    for (const [i, p] of PRODUCTS.entries()) {
      const item = r.items[i];
      requireRule(item && item.id === p.id, "Неизвестный товар в истории.");
      for (const k of ["demand", "sold", "lost", "spoiled", "left", "price"])
        requireRule(
          integer(item[k]) && item[k] >= 0 && item[k] < 1e8,
          "Некорректные продажи.",
        );
      requireRule(
        item.demand === item.sold + item.lost &&
          finite(item.before) &&
          finite(item.after) &&
          finite(item.observedBase) &&
          finite(item.factor) &&
          item.factor > 0,
        "Повреждена адаптация дня.",
      );
      requireRule(
        [item.before, item.after, item.observedBase].every(
          (v) => v >= 0.5 && v <= 60,
        ),
        "Оценка в отчёте вне границ.",
      );
    }
    const sum = (fn) =>
      r.items.reduce((n, it, i) => n + fn(it, PRODUCTS[i]), 0);
    requireRule(
      r.sold === sum((it) => it.sold) &&
        r.lost === sum((it) => it.lost) &&
        r.revenue === sum((it) => it.sold * it.price) &&
        r.cogs === sum((it, p) => it.sold * p.cost) &&
        r.spoilage === sum((it, p) => it.spoiled * p.cost) &&
        r.rent === LEVELS[r.level].rent,
      "Строки отчёта не совпадают с итогами.",
    );
  }
  return s;
}

function active(s) {
  validateGame(s);
  requireRule(
    s.status === "playing",
    "Магазин закрыт из-за долга. Начните новую игру.",
  );
}
function product(id) {
  const p = PRODUCTS.find((p) => p.id === id);
  requireRule(p, "Неизвестный товар.");
  return p;
}
export function changePrice(s, id, cents) {
  active(s);
  const p = product(id);
  requireRule(
    integer(cents) && cents >= 100 && cents <= p.reference * 4,
    `Цена должна быть от 1 до ${(p.reference * 4) / 100} ₽.`,
  );
  const n = clone(s);
  n.prices[id] = cents;
  return validateGame(n);
}
export function buy(s, order) {
  active(s);
  requireRule(
    order && typeof order === "object" && !Array.isArray(order),
    "Неверный заказ.",
  );
  let cost = 0,
    qty = 0;
  for (const [id, count] of Object.entries(order)) {
    const p = product(id);
    requireRule(
      integer(count) && count >= 0 && count <= 1000,
      "Количество должно быть целым числом от 0 до 1000.",
    );
    cost += count * p.cost;
    qty += count;
  }
  requireRule(qty > 0, "Добавьте товары в заказ.");
  requireRule(
    cost <= s.cash,
    "Не хватает денег на весь заказ. Уменьшите закупку.",
  );
  requireRule(
    totalStock(s) + qty <= LEVELS[s.level].capacity,
    "Весь заказ не помещается на полках. Уменьшите закупку.",
  );
  const n = clone(s);
  n.cash -= cost;
  for (const p of PRODUCTS) {
    const count = order[p.id] || 0;
    if (!count) continue;
    const expires = s.day + p.life - 1,
      last = n.inventory[p.id].at(-1);
    if (last && last.expires === expires) last.qty += count;
    else n.inventory[p.id].push({ qty: count, cost: p.cost, expires });
  }
  return validateGame(n);
}
export function upgrade(s) {
  active(s);
  const next = LEVELS[s.level + 1];
  requireRule(next, "Вы уже управляете торговой сетью.");
  requireRule(s.cash >= next.upgrade, "На расширение пока не хватает денег.");
  const n = clone(s);
  n.level++;
  n.cash -= next.upgrade;
  n.invested += next.upgrade;
  return validateGame(n);
}
export function resetLearning(s) {
  validateGame(s);
  const n = clone(s);
  n.learning.estimates = Object.fromEntries(
    PRODUCTS.map((p) => [p.id, p.prior]),
  );
  n.learning.updates = 0;
  n.learning.resets++;
  return validateGame(n);
}
export function toggleLearning(s, enabled) {
  validateGame(s);
  requireRule(typeof enabled === "boolean", "Неверное состояние адаптации.");
  const n = clone(s);
  n.learning.enabled = enabled;
  return validateGame(n);
}
export function random01(seed, day, index) {
  let x =
    (seed ^ Math.imul(day, 374761393) ^ Math.imul(index + 1, 668265263)) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function context(s) {
  const weather = ["sun", "cloud", "rain", "heat"][
    Math.floor(random01(s.seed, s.day, 99) * 4)
  ];
  const weekend = (s.day - 1) % 7 >= 5;
  const fair = s.day % 5 === 3;
  return {
    weather,
    weekend,
    fair,
    traffic:
      (weekend ? 1.15 : 1) * (fair ? 1.2 : 1) * (weather === "rain" ? 0.85 : 1),
  };
}
export function demandFactor(s, p) {
  const c = context(s);
  const weatherFactor =
    c.weather === "heat"
      ? p.id === "water"
        ? 1.4
        : p.id === "coffee"
          ? 0.8
          : 1
      : 1;
  return (
    c.traffic *
    weatherFactor *
    LEVELS[s.level].multiplier *
    (p.reference / s.prices[p.id]) ** p.elasticity
  );
}
export function marketDemand(s) {
  return Object.fromEntries(
    PRODUCTS.map((p, i) => [
      p.id,
      Math.min(
        10000,
        Math.max(
          0,
          Math.round(
            p.trueBase *
              demandFactor(s, p) *
              (0.85 + random01(s.seed, s.day, i) * 0.3),
          ),
        ),
      ),
    ]),
  );
}
export function recommendation(s) {
  validateGame(s);
  let budget = Math.max(0, s.cash - LEVELS[s.level].rent),
    room = LEVELS[s.level].capacity - totalStock(s);
  const items = PRODUCTS.map((p) => {
    const forecast = Math.max(
      1,
      Math.ceil(s.learning.estimates[p.id] * demandFactor(s, p)),
    );
    const target = Math.ceil(forecast * 1.15);
    return {
      id: p.id,
      forecast,
      target,
      need: Math.max(0, target - stock(s, p.id)),
      quantity: 0,
    };
  });
  // Round-robin allocation keeps a mixed assortment while reserving tomorrow's rent.
  let added = true;
  while (added && room > 0) {
    added = false;
    for (const [i, p] of PRODUCTS.entries()) {
      const item = items[i];
      if (item.quantity < item.need && budget >= p.cost && room > 0) {
        item.quantity++;
        budget -= p.cost;
        room--;
        added = true;
      }
    }
  }
  const cost = items.reduce((n, i) => n + i.quantity * product(i.id).cost, 0);
  return {
    items,
    cost,
    limited: items.some((i) => i.quantity < i.need),
    order: Object.fromEntries(items.map((i) => [i.id, i.quantity])),
  };
}

/** Accounting accepts a demand vector so tests can independently specify exact sales. */
export function settleDay(s, demands) {
  active(s);
  requireRule(
    s.day < 10000,
    "Достигнут предел симуляции. Экспортируйте игру и начните новую.",
  );
  requireRule(demands && typeof demands === "object", "Неверный спрос.");
  for (const p of PRODUCTS)
    requireRule(
      integer(demands[p.id]) && demands[p.id] >= 0 && demands[p.id] <= 10000,
      "Неверный спрос товара.",
    );
  const n = clone(s),
    report = {
      day: s.day,
      level: s.level,
      context: context(s),
      revenue: 0,
      cogs: 0,
      spoilage: 0,
      rent: LEVELS[s.level].rent,
      profit: 0,
      sold: 0,
      lost: 0,
      cashAfter: 0,
      adapted: s.learning.enabled,
      items: [],
    };
  for (const p of PRODUCTS) {
    const demand = demands[p.id],
      sold = Math.min(demand, stock(s, p.id));
    let remaining = sold,
      spoiled = 0;
    for (const batch of n.inventory[p.id]) {
      const take = Math.min(remaining, batch.qty);
      remaining -= take;
      batch.qty -= take;
      report.cogs += take * batch.cost;
      if (batch.qty && batch.expires <= s.day) {
        spoiled += batch.qty;
        report.spoilage += batch.qty * batch.cost;
        batch.qty = 0;
      }
    }
    n.inventory[p.id] = n.inventory[p.id].filter((b) => b.qty > 0);
    report.revenue += sold * s.prices[p.id];
    report.sold += sold;
    report.lost += demand - sold;
    const before = s.learning.estimates[p.id],
      factor = demandFactor(s, p),
      observedBase = Math.max(0.5, Math.min(60, demand / factor));
    const after = s.learning.enabled
      ? round(
          Math.max(0.5, Math.min(60, before + ALPHA * (observedBase - before))),
        )
      : before;
    n.learning.estimates[p.id] = after;
    report.items.push({
      id: p.id,
      demand,
      sold,
      lost: demand - sold,
      spoiled,
      left: stock(n, p.id),
      price: s.prices[p.id],
      factor: round(factor),
      observedBase: round(observedBase),
      before,
      after,
    });
  }
  if (s.learning.enabled) n.learning.updates++;
  report.profit = report.revenue - report.cogs - report.spoilage - report.rent;
  n.cash += report.revenue - report.rent;
  report.cashAfter = n.cash;
  n.totalProfit += report.profit;
  n.totalRevenue += report.revenue;
  n.totalSold += report.sold;
  n.totalLost += report.lost;
  n.day++;
  if (n.cash < 0) n.status = "bankrupt";
  n.history = [...n.history, report].slice(-60);
  return validateGame(n);
}
export function closeDay(s) {
  return settleDay(s, marketDemand(s));
}
export function exportSave(s) {
  validateGame(s);
  return JSON.stringify(
    { format: "lavka-save", version: SCHEMA, game: s },
    null,
    2,
  );
}
export function importSave(text) {
  requireRule(
    typeof text === "string" && new TextEncoder().encode(text).length <= 262144,
    "Сохранение должно быть не больше 256 КБ.",
  );
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new RuleError("Это не корректный JSON-файл сохранения.");
  }
  requireRule(
    data?.format === "lavka-save" && data.version === SCHEMA,
    "Это не сохранение «Лавки» поддерживаемой версии.",
  );
  return clone(validateGame(data.game));
}
