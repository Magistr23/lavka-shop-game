import {
  PRODUCTS,
  LEVELS,
  createGame,
  stock,
  totalStock,
  inventoryValue,
  changePrice,
  buy,
  upgrade,
  resetLearning,
  toggleLearning,
  context,
  recommendation,
  closeDay,
  exportSave,
  importSave,
} from "./core.js";
import { GameStore, ConflictError, CorruptSaveError } from "./store.js";
import { initialView } from "./navigation.js";
const $ = (s) => document.querySelector(s),
  money = (n) =>
    new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: n % 100 ? 2 : 0,
    }).format(n / 100),
  num = (n) =>
    new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(n),
  esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const weekdays = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
];
const weatherNames = {
  sun: "Солнечно",
  cloud: "Облачно",
  rain: "Дождливый день",
  heat: "Сегодня жарко",
};
const store = new GameStore();
let slot,
  view = "shop",
  cart = {},
  busy = false,
  stale = false,
  rawCorrupt = null,
  modalConfirm = null,
  toastTimer;
let channel;
try {
  channel = new BroadcastChannel("lavka-updates");
  channel.onmessage = (e) => {
    if (slot && e.data !== slot.revision) {
      stale = true;
      render();
    }
  };
} catch {}
const game = () => slot.game,
  locked = () => busy || stale || !slot || game().status !== "playing";
const disabled = () => (locked() ? "disabled" : "");
function toast(message, error = false) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").className = `toast${error ? " error" : ""}`;
  $("#toast").hidden = false;
  toastTimer = setTimeout(
    () => ($("#toast").hidden = true),
    error ? 10000 : 4500,
  );
}
function download(text, name) {
  const url = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function dialog(title, body, confirm, label = "Подтвердить", danger = false) {
  if ($("#modal").open) return;
  modalConfirm = confirm;
  $("#modal-content").innerHTML =
    `<div class="modal-inner"><div class="modal-top"><h2 id="modal-title">${esc(title)}</h2><button class="modal-close" data-action="close-modal" aria-label="Закрыть окно">×</button></div>${body}<div class="modal-actions">${confirm ? `<button class="btn secondary" data-action="close-modal">Отмена</button><button class="btn ${danger ? "danger" : ""}" data-action="confirm-modal">${esc(label)}</button>` : '<button class="btn" data-action="close-modal">Вернуться в магазин</button>'}</div><div id="modal-error" class="error-box" role="alert" hidden></div></div>`;
  $("#modal").showModal();
}
function dismiss() {
  modalConfirm = null;
  $("#modal").close();
}
async function mutate(fn, message) {
  if (busy) return false;
  if (stale) {
    toast("Загрузите сохранение из другой вкладки.", true);
    return false;
  }
  busy = true;
  render();
  try {
    slot = await store.commit(slot.revision, fn);
    channel?.postMessage(slot.revision);
    if (message) toast(message);
    return true;
  } catch (error) {
    if (error instanceof ConflictError) stale = true;
    toast(
      error.message ||
        "Не удалось сохранить действие. Оно не применено; попробуйте ещё раз.",
      true,
    );
    const errorBox = $("#modal-error");
    if (errorBox) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    }
    return false;
  } finally {
    busy = false;
    render();
  }
}
function setBanner() {
  const banner = $("#storage-banner");
  banner.hidden = !(stale || store.notice);
  banner.innerHTML = stale
    ? 'Игра изменена в другой вкладке. Ваши неподтверждённые закупки пока не применены. <button class="btn small secondary" data-action="reload-save">Загрузить сохранение</button>'
    : esc(store.notice);
}
function shopArt() {
  return `<svg class="shop-art" viewBox="0 0 260 195" role="img" aria-label="Иллюстрация вашего магазина"><ellipse cx="141" cy="180" rx="103" ry="10" fill="#cbded2"/><path d="M59 66h158v108H59Z" fill="#fcf7e9"/><path d="M69 94h64v65H69Z" fill="#bfd7ce"/><path d="M140 94h42v80h-42Z" fill="#527971"/><path d="M148 101h26v48h-26Z" fill="#bcd6cf"/><path d="M61 87h153v8H61Z" fill="#e0c6a2"/><path d="m52 60 17-28h133l21 28Z" fill="#31564c"/><rect x="81" y="35" width="109" height="24" rx="4" fill="#fcf6e8"/><text x="135" y="52" text-anchor="middle" fill="#31564c" font-size="16" font-family="Arial" font-weight="bold">ЛАВКА${game().level === 3 ? " ×3" : ""}</text><path d="M52 60h171v21H52Z" fill="#ec936a"/>${[52, 90, 128, 166, 204].map((x) => `<path d="M${x} 60h19v21c0 12-19 12-19 0Z" fill="#fcf1da"/>`).join("")}<path d="M76 104h51v6H76Zm0 17h51v6H76Zm0 18h51v6H76Z" fill="#f2e7ca"/><path d="M79 97h9v7h-9Zm15 0h8v7h-8Zm14 0h12v7h-12Z" fill="#c17d56"/><path d="M80 114h14v7H80Zm20 0h9v7h-9Zm14 0h9v7h-9Z" fill="#6c9d6c"/><path d="M78 132h9v7h-9Zm15 0h10v7H93Zm16 0h14v7h-14Z" fill="#dfa25a"/><circle cx="177" cy="153" r="2" fill="#e5c688"/><rect x="187" y="138" width="41" height="38" rx="3" fill="#b5916c"/><path d="M190 145h35m-35 9h35m-35 10h35" stroke="#d5b68c" stroke-width="3"/><circle cx="196" cy="137" r="7" fill="#d7864e"/><circle cx="212" cy="137" r="7" fill="#bb6e42"/><path d="M33 176h17l4-29H29Z" fill="#799b80"/><path d="M41 151v-37m0 14c-22-21-19 12 0 12m0-15c18-23 23 11 0 17" stroke="#527958" stroke-width="5" fill="none"/><path d="M234 172h12v-42h-12Z" fill="#e7c495"/><circle cx="240" cy="120" r="15" fill="#87a777"/></svg>`;
}
function metric(label, value, detail, ic, cls = "") {
  return `<div class="metric"><div class="metric-label">${icon(ic)}${label}</div><div class="metric-value ${cls}">${value}</div><small>${detail}</small></div>`;
}
function cartTotals() {
  return PRODUCTS.reduce(
    (r, p) => ({
      cost: r.cost + (cart[p.id] || 0) * p.cost,
      qty: r.qty + (cart[p.id] || 0),
    }),
    { cost: 0, qty: 0 },
  );
}
function renderShop() {
  const s = game(),
    l = LEVELS[s.level],
    c = context(s),
    rec = recommendation(s),
    next = LEVELS[s.level + 1],
    ct = cartTotals();
  return `<div class="intro"><div><h1>Большой бизнес<br>начинается с маленькой лавки.</h1><p>Здесь всё в ваших руках: ассортимент, цены и следующий шаг. Откройте магазин и узнайте, что выберут покупатели.</p></div><span class="pill">${s.level === 3 ? "Цель достигнута!" : "Путь к своей сети"}</span></div>
${s.status === "bankrupt" ? '<div class="panel bankrupt"><h2>Лавке нужна новая история</h2><p>Денег не хватило на аренду. Посмотрите результаты, скачайте сохранение или начните заново.</p></div>' : ""}
<section class="hero"><div class="hero-copy"><span class="small-label">ВАШ БИЗНЕС · УРОВЕНЬ ${s.level + 1} ИЗ 4</span><h2>${l.name}</h2><p>${s.day === 1 ? "Первая закупка, первые покупатели. Сделайте запас и установите свои цены." : s.level === 3 ? "Три магазина под вашим управлением. Сеть открыта — теперь сделайте её прибыльной." : "Один удачный день — хорошо. Устойчивая прибыль — ещё лучше."}</p><div class="growth-track" aria-label="Прогресс: ${s.level + 1} из 4">${LEVELS.map((_, i) => `<span class="${i <= s.level ? "done" : ""}"></span>`).join("")}</div></div>${shopArt()}</section>
<section class="metrics" aria-label="Показатели магазина">${metric("В кассе", money(s.cash), "Доступно для закупки", "coins")}${metric("На полках", `${totalStock(s)} <span class="muted">/ ${l.capacity}</span>`, "единиц товара", "box")}${metric("Прибыль за всё время", money(s.totalProfit), s.day === 1 ? "Первый день впереди" : `За ${s.day - 1} торговых дней`, "chart", s.totalProfit < 0 ? "negative" : s.totalProfit > 0 ? "positive" : "")}</section>
<div class="shop-layout"><section><div class="section-heading"><h2>Что на полках</h2><span>6 товаров · ваши цены</span></div><div class="products">${PRODUCTS.map((p) => `<article class="product"><div class="product-art ${p.color}"><span class="stock-badge">${stock(s, p.id)} ${p.unit} на полке</span><svg aria-hidden="true"><use href="#p-${p.icon}"/></svg></div><div class="product-body"><h3>${p.name}</h3><div class="product-note">Закупка ${money(p.cost)} · хранение ${p.life} дн.<br>Прогноз: ${rec.items.find((i) => i.id === p.id).forecast} ${p.unit} / день</div><div class="price-row"><label for="price-${p.id}">Ваша цена</label><div class="price-input"><input id="price-${p.id}" data-price="${p.id}" inputmode="decimal" value="${s.prices[p.id] / 100}" aria-label="Цена: ${p.name}" ${disabled()}><span>₽</span></div></div><div class="quantity"><label for="qty-${p.id}">В закупку</label><div class="stepper"><button data-step="-1" data-product="${p.id}" aria-label="Уменьшить закупку: ${p.name}" ${disabled()}>−</button><input id="qty-${p.id}" data-qty="${p.id}" inputmode="numeric" type="number" min="0" max="1000" value="${cart[p.id] || 0}" aria-label="Закупить: ${p.name}" ${disabled()}><button data-step="1" data-product="${p.id}" aria-label="Увеличить закупку: ${p.name}" ${disabled()}>+</button></div></div></div></article>`).join("")}</div><p class="game-note">Цена сохраняется сразу. Товары из закупки попадают на полки после подтверждения заказа.</p></section>
<aside class="planning"><section class="panel"><h3>План на сегодня</h3><div class="weather-line">${icon("sun")}${weatherNames[c.weather]}</div><p class="weather-note">${c.weather === "heat" ? "В жару чаще покупают воду, реже — кофе." : c.weather === "rain" ? "Из-за дождя поток покупателей ниже на 15%." : "Обычный поток покупателей."}${c.weekend ? " Выходной: покупателей на 15% больше." : ""}${c.fair ? " Рядом ярмарка: поток выше на 20%." : ""}</p><div class="line"><span>Аренда за день</span><strong>${money(l.rent)}</strong></div><hr class="divider"><div class="line"><span>В закупке</span><strong id="cart-count">${ct.qty} ед.</strong></div><div class="line total"><span>К оплате</span><strong id="cart-cost">${money(ct.cost)}</strong></div><div class="button-stack"><button class="btn secondary full" data-action="plan" ${disabled()}>${icon("spark")} По плану советника</button><button class="btn full" data-action="buy" ${disabled()}>Закупить товары</button></div><p class="note">${rec.limited ? "План ограничен бюджетом или местом на полках. " : ""}Советник оставляет деньги на аренду. Закупки не делает сам.</p><hr class="divider"><button class="btn orange full" data-action="trade" ${disabled()}>Открыть магазин · день ${s.day}</button><p class="note">Один клик — один торговый день. Аренда спишется, непроданный товар с истёкшим сроком — тоже.</p></section>
${next ? `<section class="panel upgrade-panel"><span class="small-label" style="color:#b4cabb">СЛЕДУЮЩАЯ СТУПЕНЬ</span><h3 style="margin-top:9px">${next.name}</h3><p class="note">${next.capacity} мест на полках · аренда ${money(next.rent)}<br>Поток покупателей ×${next.multiplier}</p><div class="goal-progress"><div style="width:${Math.max(0, Math.min(100, (s.cash / next.upgrade) * 100))}%"></div></div><button class="btn full" data-action="upgrade" ${disabled()}>Расширить · ${money(next.upgrade)}</button></section>` : '<section class="panel tip"><strong>Вы открыли торговую сеть</strong>Цель достигнута. Можно продолжать торговлю, сравнивать результаты и пробовать другую ценовую стратегию.</section>'}</aside></div>`;
}
function reportBody(r) {
  return `<div class="report-highlight"><div><span class="muted">Чистая прибыль</span><strong class="${r.profit < 0 ? "negative" : "positive"}">${money(r.profit)}</strong></div><span class="pill green">Продано ${r.sold} ед.</span></div><div class="report-numbers"><div><span>Выручка</span><strong>${money(r.revenue)}</strong></div><div><span>Себестоимость</span><strong>−${money(r.cogs)}</strong></div><div><span>Просрочка</span><strong>−${money(r.spoilage)}</strong></div><div><span>Аренда</span><strong>−${money(r.rent)}</strong></div></div><p class="note">Прибыль = выручка − себестоимость проданного − просрочка − аренда. В кассе после дня: ${money(r.cashAfter)}. ${r.lost ? `Не хватило товара для ${r.lost} покупок.` : "Товара хватило всем покупателям."}</p><div class="table-scroll"><table><thead><tr><th>Товар</th><th>Спрос</th><th>Продано</th><th>Упущено</th><th>Списано</th><th>Остаток</th></tr></thead><tbody>${r.items.map((it, i) => `<tr><td>${PRODUCTS[i].name}</td><td>${it.demand}</td><td>${it.sold}</td><td>${it.lost}</td><td>${it.spoiled}</td><td>${it.left}</td></tr>`).join("")}</tbody></table></div><p class="note">${r.adapted ? "Советник обновил прогнозы на основе этого спроса. Сравнение «до / после» — в разделе «Советник»." : "Обучение было выключено: прогнозы не изменились."}</p>`;
}
function renderAnalytics() {
  const s = game(),
    hist = s.history,
    max = Math.max(1, ...hist.slice(-14).map((r) => Math.abs(r.profit)));
  return `<div class="page-head"><h1>Результаты, а не догадки.</h1><p>Что заработали, что потеряли и где можно сделать лучше. Сохраняются последние 60 дней; общие итоги — за всю игру.</p></div><div class="metrics">${metric("Выручка", money(s.totalRevenue), "За всю игру", "coins")}${metric("Прибыль", money(s.totalProfit), "С учётом аренды и просрочки", "chart", s.totalProfit < 0 ? "negative" : "positive")}${metric("Продано", num(s.totalSold), "единиц товара", "box")}</div>${
    hist.length
      ? `<section class="card"><h2>Прибыль по дням</h2><div class="chart" role="img" aria-label="Прибыль последних дней: ${hist
          .slice(-14)
          .map((r) => `день ${r.day}: ${money(r.profit)}`)
          .join("; ")}">${hist
          .slice(-14)
          .map(
            (r) =>
              `<div class="bar-wrap" title="День ${r.day}: ${money(r.profit)}"><div class="bar ${r.profit < 0 ? "loss" : ""}" style="height:${Math.max(2, (Math.abs(r.profit) / max) * 100)}%"></div><small>${r.day}</small></div>`,
          )
          .join(
            "",
          )}</div><p class="chart-caption">Зелёный — прибыль, терракотовый — убыток. Высота — абсолютная сумма. Точные значения в таблице.</p></section><section class="card"><h2>История торговли</h2><div class="table-scroll"><table><thead><tr><th>День</th><th>Выручка</th><th>Прибыль</th><th>Продано</th><th>Упущено</th><th>Отчёт</th></tr></thead><tbody>${[
          ...hist,
        ]
          .reverse()
          .map(
            (r) =>
              `<tr><td>${r.day}</td><td>${money(r.revenue)}</td><td class="${r.profit < 0 ? "negative" : "positive"}">${money(r.profit)}</td><td>${r.sold}</td><td>${r.lost}</td><td><button class="history-button" data-report="${r.day}">Открыть</button></td></tr>`,
          )
          .join("")}</tbody></table></div></section>`
      : '<section class="card empty"><h2>История ещё впереди</h2><p>Закупите товары и откройте магазин.<br>Здесь появится подробный отчёт первого дня.</p><button class="btn" data-view="shop">В магазин</button></section>'
  }<section class="card"><h2>Проверка баланса</h2><p>Касса ${money(s.cash)} + товары по закупке ${money(inventoryValue(s))} + вложения в расширение ${money(s.invested)} = стартовые 3 000 ₽ + прибыль ${money(s.totalProfit)}.</p></section>`;
}
function renderLearning() {
  const s = game(),
    last = s.history.at(-1),
    rec = recommendation(s);
  return `<div class="page-head"><span class="pill green">Локальная модель · без платного ИИ</span><h1 style="margin-top:16px">Советник учится у покупателей.</h1><p>Не угадывает и не тратит деньги за вас. Он корректирует базовый спрос после каждого дня, а затем учитывает вашу цену, погоду и размер магазина.</p></div><section class="card"><div class="section-heading"><h2>Прогноз под вашим контролем</h2><span>Обновлений: ${s.learning.updates}</span></div><label class="switch-label"><input type="checkbox" data-action="toggle-learning" ${s.learning.enabled ? "checked" : ""} ${busy || stale ? "disabled" : ""}>Обновлять прогноз после торгового дня</label><p class="note">Выключите, чтобы сравнить с фиксированным прогнозом. Сброс вернёт исходные оценки, но не удалит деньги, полки или отчёты.</p><div class="toolbar"><button class="btn secondary" data-action="reset-learning" ${busy || stale ? "disabled" : ""}>Сбросить обучение</button><span class="note">Сбросов: ${s.learning.resets}</span></div><div class="table-scroll"><table><thead><tr><th>Товар</th><th>Стартовая база</th><th>Текущая база</th><th>Прогноз сегодня</th><th>Закупить</th></tr></thead><tbody>${PRODUCTS.map((p, i) => `<tr><td>${p.name}</td><td>${p.prior}</td><td>${num(s.learning.estimates[p.id])}</td><td>${rec.items[i].forecast}</td><td>${rec.items[i].quantity}</td></tr>`).join("")}</tbody></table></div><p class="note">База — спрос при обычной погоде, справочной цене и одном киоске. Прогноз — округлённый спрос с сегодняшними факторами. Закупка включает 15% запаса за вычетом остатков, с ограничением кассы и вместимости.</p></section>
${last ? `<section class="card"><h2>Что изменил день ${last.day}</h2><p>${last.adapted ? "Источник изменения — попытки покупок, включая покупателей, которым не хватило товара. В симуляции они видны; в реальном магазине такие данные пришлось бы собирать отдельно." : "В этот день обучение было отключено. Новые наблюдения не изменили оценки."}</p><div class="table-scroll"><table><thead><tr><th>Товар</th><th>Спрос, ед.</th><th>Фактор дня</th><th>Спрос / фактор</th><th>Было</th><th>Стало</th></tr></thead><tbody>${last.items.map((it, i) => `<tr><td>${PRODUCTS[i].name}</td><td>${it.demand}</td><td>×${num(it.factor)}</td><td>${num(it.observedBase)}</td><td>${num(it.before)}</td><td>${num(it.after)}</td></tr>`).join("")}</tbody></table></div><p class="note">Это исторические значения на момент закрытия дня. После сброса или новых дней текущая база выше может отличаться.</p></section>` : '<section class="card tip"><strong>Первое наблюдение будет после торговли</strong>Попробуйте план советника, откройте магазин и вернитесь сюда: увидите конкретные данные и изменение каждой оценки.</section>'}
<section class="card"><h2>Одна формула. Никакого чёрного ящика.</h2><div class="formula">Новая база = старая база + 0,25 × (наблюдаемый базовый спрос − старая база)</div><p class="note">Наблюдаемый базовый спрос = спрос / фактор дня, в границах 0,5…60. Оценка тоже ограничена 0,5…60 и округляется до 4 знаков. Фактор дня = поток × жара × размер магазина × (справочная цена / ваша цена)<sup>эластичность</sup>. Справочные цены: ${PRODUCTS.map((p) => `${p.name.toLowerCase()} ${money(p.reference)}`).join("; ")}. Это сглаживание, а не нейросеть. Все параметры сохраняются в браузере вместе с игрой.</p></section>`;
}
function renderHelp() {
  return `<div class="page-head"><h1>От первой закупки до своей сети.</h1><p>Небольшая игра про решения, учёт и автоматизацию. Один торговый день занимает пару минут. Платные сервисы, аккаунты и реальные покупки не нужны.</p><div class="toolbar"><button class="btn orange" data-view="shop">${game().day === 1 ? "Начать первый день" : "Вернуться в магазин"}</button></div></div><section class="card help-steps"><div><h3>1. Подготовьте ассортимент</h3><p>На старте у вас 3 000 ₽ и пустой киоск. Введите количество или нажмите «По плану советника». Это только заполнит корзину. Нажмите «Закупить товары», чтобы оплатить весь заказ и получить товар.</p></div><div><h3>2. Выберите цены и откройтесь</h3><p>Цены сохраняются сразу. Более высокая цена снижает спрос, более низкая — увеличивает. Погода, выходные и ярмарки тоже влияют. «Открыть магазин» завершает ровно один день и показывает результат.</p></div><div><h3>3. Не путайте кассу с прибылью</h3><p>Закупка переводит деньги в товар. В расходах прибыль учитывает только проданный товар, просрочку и аренду. Товары продаются по старым партиям в первую очередь. Например, хлеб, купленный сегодня, спишется сегодня, если его не продать.</p></div><div><h3>4. Обучайте советника, а не верьте на слово</h3><p>В «Советнике» есть формула, исходные и текущие параметры, таблица наблюдений. Можно остановить обучение или сбросить его без сброса игры. Советник оставляет аренду и учитывает место на полках, но не обещает максимальную прибыль.</p></div><div><h3>5. Расширяйтесь осмотрительно</h3><p>Следующая ступень оплачивается из кассы: мини-маркет → магазин у дома → сеть из трёх магазинов. Станет больше покупателей и полок, но аренда тоже вырастет. Если касса уйдёт в минус, торговля остановится. Отчёты и экспорт останутся доступны.</p></div></section><div class="explainer-grid"><section class="card"><h2>Ваша игра — у вас</h2><p>Состояние и обучение сохраняются в IndexedDB этого браузера, на этом адресе. Очистка данных браузера удалит их. Скачайте JSON, чтобы перенести игру. Файл до 256 КБ, только формат «Лавки». Импорт заменяет игру после подтверждения.</p><div class="toolbar save-tools"><button class="btn secondary" data-action="export">Скачать JSON</button><button class="btn secondary" data-action="import" ${busy || stale ? "disabled" : ""}>Загрузить JSON</button></div></section><section class="card"><h2>Честные ограничения</h2><p>Все данные вымышлены. Рынок воспроизводим: одинаковые решения в одинаковый день дают одинаковый результат. Нет онлайн-экономики, настоящих клиентов или внешних ИИ. История — 60 последних дней, предел — 9 999 торговых дней. Это учебная модель, не бизнес-прогноз.</p><p class="note">Версия 1.1.0 · Исходники без зависимостей · Node.js 20+ для локального запуска</p></section></div>`;
}
function render() {
  if (!slot) return;
  const s = game();
  $("#day-label").textContent = `День ${s.day} · ${weekdays[(s.day - 1) % 7]}`;
  $("#save-status").textContent = busy
    ? "Сохраняем…"
    : stale
      ? "Есть новая версия"
      : store.persistent
        ? "Сохранено в браузере"
        : "Только в памяти";
  setBanner();
  document.querySelectorAll(".main-nav [data-view]").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
    if (b.dataset.view === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $("#main").innerHTML =
    view === "shop"
      ? renderShop()
      : view === "analytics"
        ? renderAnalytics()
        : view === "learning"
          ? renderLearning()
          : renderHelp();
  document
    .querySelectorAll(".top-actions [data-action]")
    .forEach((b) => (b.disabled = busy || stale));
}
function updateCart() {
  const ct = cartTotals();
  if ($("#cart-count")) $("#cart-count").textContent = `${ct.qty} ед.`;
  if ($("#cart-cost")) $("#cart-cost").textContent = money(ct.cost);
}
function switchView(next) {
  if (!["shop", "analytics", "learning", "help"].includes(next)) next = "shop";
  view = next;
  location.hash = next;
  render();
}
async function trade() {
  if (locked()) return;
  if (cartTotals().qty) {
    dialog(
      "В корзине остались товары",
      `<p>Вы ещё не оплатили закупку (${money(cartTotals().cost)}). Эти товары не появятся на полках. Сначала закупите их или продолжите без закупки.</p>`,
      () => finishTrade(),
      "Торговать без закупки",
    );
    return;
  }
  if (!totalStock(game())) {
    dialog(
      "Открыться с пустыми полками?",
      `<p>Покупатели ничего не купят, но аренда ${money(LEVELS[game().level].rent)} спишется. Можно сначала закупить товары.</p>`,
      () => finishTrade(),
      "Открыть без товаров",
    );
    return;
  }
  await finishTrade();
}
async function finishTrade() {
  if (locked()) return false;
  const ok = await mutate(closeDay);
  if (ok) {
    cart = {};
    dismiss();
    const r = game().history.at(-1);
    dialog(`День ${r.day} закрыт`, reportBody(r), null);
    render();
    return "keep";
  }
  return false;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button,a.brand");
  if (!b || b.disabled) return;
  if (b.dataset.view) {
    switchView(b.dataset.view);
    return;
  }
  if (b.matches("a.brand")) {
    switchView("shop");
    return;
  }
  if (b.dataset.report) {
    const r = game().history.find((r) => r.day === Number(b.dataset.report));
    if (r) dialog(`Отчёт за день ${r.day}`, reportBody(r), null);
    return;
  }
  if (b.dataset.step) {
    if (locked()) return;
    const id = b.dataset.product;
    cart[id] = Math.max(
      0,
      Math.min(1000, (cart[id] || 0) + Number(b.dataset.step)),
    );
    $(`#qty-${id}`).value = cart[id];
    updateCart();
    return;
  }
  const action = b.dataset.action;
  if (!action) return;
  if (action === "close-modal") {
    if (!busy) dismiss();
    return;
  }
  if (action === "confirm-modal") {
    if (busy || !modalConfirm) return;
    const fn = modalConfirm;
    modalConfirm = null;
    b.disabled = true;
    const ok = await fn();
    if (ok === false) {
      modalConfirm = fn;
      b.disabled = false;
    } else if (ok !== "keep" && modalConfirm === null && $("#modal").open)
      dismiss();
    return;
  }
  if (action === "reload-save") {
    try {
      slot = await store.load();
      stale = false;
      cart = {};
      render();
      toast("Загружена актуальная игра. Корзина очищена.");
    } catch (error) {
      toast(error.message, true);
    }
    return;
  }
  if (action === "export") {
    if (slot) download(exportSave(game()), `lavka-day-${game().day}.json`);
    return;
  }
  if (action === "export-corrupt") {
    download(JSON.stringify(rawCorrupt, null, 2), "lavka-recovery.json");
    return;
  }
  if (action === "recover") {
    dialog(
      "Начать заново?",
      "<p>Повреждённое сохранение будет заменено. Сначала скачайте его для восстановления, если оно вам нужно.</p>",
      async () => {
        try {
          slot = await store.recoverNew();
          rawCorrupt = null;
          stale = false;
          channel?.postMessage(slot.revision);
          switchView("help");
          return true;
        } catch (error) {
          toast(error.message, true);
          return false;
        }
      },
      "Создать новую игру",
      true,
    );
    return;
  }
  if (!slot || busy || stale) return;
  if (action === "plan") {
    cart = { ...recommendation(game()).order };
    render();
    toast("План в корзине. Проверьте и подтвердите закупку.");
  }
  if (action === "buy") {
    if (await mutate((s) => buy(s, cart), "Товары оплачены и уже на полках.")) {
      cart = {};
      render();
    }
  }
  if (action === "trade") await trade();
  if (action === "upgrade") {
    const next = LEVELS[game().level + 1];
    if (next)
      dialog(
        `Открыть ${next.name.toLowerCase()}?`,
        `<p>Вложение ${money(next.upgrade)}. Вместимость ${next.capacity}, поток ×${next.multiplier}, новая аренда ${money(next.rent)} в день. Товары и обучение сохранятся. Оставьте деньги на следующую закупку.</p>`,
        () => mutate(upgrade, "Магазин расширен. Поздравляем!"),
        "Расширить",
      );
  }
  if (action === "reset-learning")
    dialog(
      "Вернуть исходные прогнозы?",
      "<p>Оценки спроса и счётчик обновлений будут сброшены. Деньги, цены, товары и исторические отчёты останутся на месте.</p>",
      () => mutate(resetLearning, "Советник начинает с исходных оценок."),
      "Сбросить обучение",
    );
  if (action === "new-game")
    dialog(
      "Новая история лавки?",
      "<p>Текущая игра и обучение будут заменены. Скачайте сохранение, если хотите вернуться к ним позже.</p>",
      async () => {
        const ok = await mutate(
          () => createGame(),
          "Новая игра. У вас 3 000 ₽ и пустой киоск.",
        );
        if (ok) {
          cart = {};
          switchView("help");
        }
        return ok;
      },
      "Начать заново",
      true,
    );
  if (action === "import") {
    $("#import-file").value = "";
    $("#import-file").click();
  }
});
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.qty) {
    const n = Number(el.value);
    if (!/^\d+$/.test(el.value) || !Number.isSafeInteger(n) || n > 1000) {
      toast("Введите целое количество от 0 до 1000.", true);
      el.value = cart[el.dataset.qty] || 0;
      return;
    }
    cart[el.dataset.qty] = n;
    updateCart();
  }
  if (el.dataset.price) {
    const value = el.value.trim(),
      id = el.dataset.price;
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) {
      toast("Цена — число в рублях, не более двух знаков после запятой.", true);
      el.value = game().prices[id] / 100;
      return;
    }
    const cents = Math.round(Number(value.replace(",", ".")) * 100);
    await mutate(
      (s) => changePrice(s, id, cents),
      "Цена сохранена. Прогноз пересчитан.",
    );
  }
  if (el.dataset.action === "toggle-learning")
    await mutate(
      (s) => toggleLearning(s, el.checked),
      el.checked ? "Обучение включено." : "Обучение приостановлено.",
    );
  if (el.id === "import-file" && el.files[0]) {
    const file = el.files[0];
    try {
      if (file.size > 262144)
        throw new Error("Файл должен быть не больше 256 КБ.");
      const imported = importSave(await file.text());
      dialog(
        "Заменить текущую игру?",
        `<p>Загружается день ${imported.day}, ${LEVELS[imported.level].name.toLowerCase()}, касса ${money(imported.cash)}. Импорт заменит все данные и обучение. Сначала скачайте текущую игру, если хотите её сохранить.</p>`,
        async () => {
          const ok = await mutate(() => imported, "Сохранение загружено.");
          if (ok) {
            cart = {};
            render();
          }
          return ok;
        },
        "Загрузить",
      );
    } catch (error) {
      toast(error.message, true);
    }
  }
});
window.addEventListener("hashchange", () => {
  if (!slot) return;
  const next = initialView(game().day, location.hash);
  if (next !== view) {
    view = next;
    render();
  }
});
$("#modal").addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
  else modalConfirm = null;
});
window.addEventListener("beforeunload", (e) => {
  if (slot && !store.persistent) {
    e.preventDefault();
    e.returnValue = "";
  }
});
async function boot() {
  try {
    slot = await store.open();
    view = initialView(game().day, location.hash);
    render();
  } catch (error) {
    if (error instanceof CorruptSaveError) {
      rawCorrupt = error.raw;
      $("#main").innerHTML =
        `<section class="card"><h1>Сохранение требует внимания</h1><p style="margin:20px 0">${esc(error.message)}</p><div class="toolbar"><button class="btn secondary" data-action="export-corrupt">Скачать исходные данные</button><button class="btn danger" data-action="recover">Начать новую игру</button></div></section>`;
      $("#save-status").textContent = "Ошибка сохранения";
    } else {
      $("#main").innerHTML =
        '<section class="card"><h1>Не удалось открыть хранилище</h1><p>Данные не изменены. Обновите страницу или проверьте настройки хранения браузера.</p></section>';
      toast(error.message, true);
    }
  }
}
boot();
