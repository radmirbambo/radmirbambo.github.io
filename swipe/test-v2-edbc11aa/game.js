const STORAGE_KEY = "swipe-builder.progress.v2:" + location.pathname.replace(/index\.html$/, "");
const TELEGRAM_LIMIT = 3500;
const ICONS = { left: "✕", up: "⭐", right: "♥" };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const app = document.querySelector("#game");
const toast = document.querySelector("#toast");

let content;
let steps;
let state;
let toastTimer;

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function button(label, className, action) {
  const element = node("button", className, label);
  element.type = "button";
  if (action) element.addEventListener("click", action);
  return element;
}

function screen(title, className = "") {
  const section = node("section", "screen " + className);
  section.setAttribute("aria-label", title);
  return section;
}

function freshState() {
  return { step: 0, votes: {}, pick: null, answers: {} };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Number.isInteger(saved.step) && steps[saved.step] &&
        saved.votes && saved.answers) return saved;
  } catch {
    // The game can still run when storage is unavailable.
  }
  return freshState();
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep the current run playable without persistent storage.
  }
}

function go(step) {
  state.step = step;
  save();
  render(true);
}

function next() {
  go(state.step + 1);
}

function previousCard() {
  return steps.findLastIndex((step, index) => index < state.step && step.kind === "card");
}

function backButton() {
  const index = previousCard();
  const element = button("Назад", "quiet back", () => {
    delete state.votes[steps[index].key];
    go(index);
  });
  element.disabled = index < 0;
  element.setAttribute("aria-label", "Назад на одну карточку");
  return element;
}

function backRow() {
  const row = node("div", "back-row");
  row.append(backButton());
  return row;
}

const SOUND_KEY = "swipe-me.sound.v1";
const MUSIC_VOLUME = 0.35;
const music = document.querySelector("#music");
let audioContext;
let musicGain;
let soundEnabled = true;
try {
  soundEnabled = localStorage.getItem(SOUND_KEY) !== "off";
} catch {
  // Keep the current preference when storage is unavailable.
}

const soundButton = button("", "sound-toggle emoji", () => {
  soundEnabled = music.paused;
  if (soundEnabled) {
    playMusic();
  } else {
    music.pause();
  }
  try {
    localStorage.setItem(SOUND_KEY, soundEnabled ? "on" : "off");
  } catch {
    // Keep the current preference when storage is unavailable.
  }
  updateSoundButton();
});
document.body.append(soundButton);
music.addEventListener("playing", updateSoundButton);
music.addEventListener("pause", updateSoundButton);
updateSoundButton();

function updateSoundButton() {
  const playing = soundEnabled && !music.paused;
  soundButton.textContent = playing ? "🔊" : "🔇";
  soundButton.setAttribute("aria-label", playing ? "Выключить музыку" : "Включить музыку");
}

function playMusic() {
  if (!soundEnabled || !music.paused) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (AudioContext) {
    if (!audioContext) {
      audioContext = new AudioContext();
      musicGain = audioContext.createGain();
      audioContext.createMediaElementSource(music).connect(musicGain).connect(audioContext.destination);
    }
    musicGain.gain.cancelScheduledValues(audioContext.currentTime);
    musicGain.gain.setValueAtTime(0, audioContext.currentTime);
    audioContext.resume().catch(updateSoundButton);
  } else {
    music.volume = MUSIC_VOLUME;
  }

  // Call play while the tap still grants permission on iOS.
  music.play().then(() => {
    if (musicGain && soundEnabled && !music.paused) {
      musicGain.gain.linearRampToValueAtTime(MUSIC_VOLUME, audioContext.currentTime + 1.4);
    }
    updateSoundButton();
  }).catch(updateSoundButton);
}

let preloadedPhotos = new Map();
const versionedPhoto = (path) => path ? path + "?v=" + content.version : undefined;

function cardImage(deck, index) {
  return versionedPhoto(deck.cards[index].img);
}

function preloadCards(index) {
  const upcoming = steps.slice(index).filter(({ kind }) => kind === "card").slice(0, 3);
  const nextPhotos = new Map();
  upcoming.forEach(({ deck, cardIndex }) => {
    const path = cardImage(deck, cardIndex);
    if (!path) return;
    const image = preloadedPhotos.get(path) || new Image();
    if (!image.src) image.src = path;
    nextPhotos.set(path, image);
  });
  preloadedPhotos = nextPhotos;
}

function creditLicenseUrl(license) {
  const cc = /^CC (BY(?:-SA)?) (\d+\.\d+)$/i.exec(license);
  if (cc) return `https://creativecommons.org/licenses/${cc[1].toLowerCase()}/${cc[2]}/`;
  if (/^CC0(?: 1\.0)?$/i.test(license)) return "https://creativecommons.org/publicdomain/zero/1.0/";
  if (license === "Unsplash License") return "https://unsplash.com/license";
  if (license === "Pexels License") return "https://www.pexels.com/license/";
}

function creditLink(label, url) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return node("span", "", label);
  const link = node("a", "", label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

async function loadPhotoCredits(list) {
  const response = await fetch("credits.json?v=" + content.version);
  if (!response.ok) throw new Error("Cannot load photo credits");
  const { photoFiles = [] } = await response.json();
  const groups = await Promise.all(photoFiles.map(async (file) => {
    try {
      const group = await fetch(file + "?v=" + content.version);
      return group.ok ? await group.json() : null;
    } catch {
      return null;
    }
  }));
  for (const group of groups) {
    const entries = Array.isArray(group) ? group : group?.photos || [];
    for (const credit of entries) {
      const title = credit.title || credit.file || credit.img || credit.path || credit.asset;
      if (!title || !credit.license) continue;
      const line = node("li");
      const license = credit.license.split(/\s*\(|\s+·\s+/)[0];
      line.append(creditLink(title, credit.sourceUrl || credit.source_url || credit.url || credit.source),
        document.createTextNode(" · " + (credit.author || credit.creator || "Автор не указан") + " · "),
        creditLink(license, credit.licenseUrl || credit.license_url || creditLicenseUrl(license)),
        document.createTextNode(" · " + (credit.modifications || "кадрировано и сжато")));
      list.append(line);
    }
  }
  if (!list.childElementCount) list.append(node("li", "", "Авторы фотографий пока не указаны"));
}

function photoCredits() {
  const footer = node("div", "photo-credits");
  const link = node("a", "", "Фото");
  const list = node("ul");
  list.id = "photo-credits";
  list.hidden = true;
  link.href = "#photo-credits";
  link.setAttribute("aria-controls", list.id);
  link.setAttribute("aria-expanded", "false");
  let loading;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    list.hidden = !list.hidden;
    link.setAttribute("aria-expanded", String(!list.hidden));
    if (list.hidden) return;
    if (!loading) {
      list.setAttribute("aria-busy", "true");
      loading = loadPhotoCredits(list)
        .catch(() => list.replaceChildren(node("li", "", "Не удалось загрузить авторов фотографий")))
        .finally(() => list.removeAttribute("aria-busy"));
    }
    loading.then(() => {
      if (!list.hidden && footer.isConnected) link.scrollIntoView({ block: "start" });
    });
  });
  footer.append(link, list);
  return footer;
}

function art(emoji, variant, path) {
  const element = node("div", "art art--" + variant);
  element.setAttribute("aria-hidden", "true");
  element.append(node("span", "spark"), node("span", "spark"),
    node("div", "emoji emblem", emoji));
  if (path) {
    const image = node("img", "art-photo");
    image.alt = "";
    image.draggable = false;
    image.addEventListener("load", () => element.classList.add("has-photo"), { once: true });
    image.addEventListener("error", () => image.remove(), { once: true });
    image.src = path;
    element.prepend(image);
  }
  return element;
}

function deckProgress(index) {
  const number = "Колода " + (index + 1) + " из " + content.decks.length;
  const header = node("div", "deck-head");
  header.append(node("p", "deck-count", number));
  return header;
}

function track(deckIndex) {
  const bar = node("div", "track");
  bar.setAttribute("aria-hidden", "true");
  content.decks.forEach((_, index) => bar.append(node("span", index <= deckIndex ? "filled" : "")));
  return bar;
}

function cover({ title, emoji, variant, photo, body, label, deckIndex, action = next }) {
  const section = screen(title, "centered");
  const panel = node("div", "panel");
  const copy = node("div", "cover-copy");
  copy.append(node("h1", variant === "intro" ? "intro-title" : "", title), ...body,
    button(label, "primary", action));
  panel.append(art(emoji, variant, photo), copy);
  if (deckIndex !== undefined) section.append(deckProgress(deckIndex), track(deckIndex));
  section.append(panel);
  if (previousCard() >= 0) section.append(backRow());
  return section;
}

function introScreen() {
  const { title, text, hint, button: label } = content.intro;
  return cover({
    title, emoji: "💌", variant: "intro", label,
    action: () => { playMusic(); next(); },
    body: [node("p", "", "От " + content.fromGenitive), node("p", "", text), node("p", "hint", hint)],
  });
}

function deckScreen({ deck, deckIndex }) {
  return cover({
    title: deck.title, emoji: deck.emoji, variant: "deck", photo: versionedPhoto(deck.img), label: "Начать колоду", deckIndex,
    body: deck.subtitle ? [node("p", "", deck.subtitle)] : [],
  });
}

function cardScreen(step) {
  const { deck, deckIndex, card, cardIndex } = step;
  const section = screen(deck.title);
  const header = deckProgress(deckIndex);
  const number = node("p", "card-count", (cardIndex + 1) + " / " + deck.cards.length);
  number.setAttribute("aria-label", "Карточка " + (cardIndex + 1) + " из " + deck.cards.length);
  header.append(number);

  const stack = node("div", "stack");
  const upcoming = deck.cards[cardIndex + 1];
  if (upcoming) {
    const behind = node("div", "panel card behind");
    behind.setAttribute("aria-hidden", "true");
    behind.append(art(upcoming.emoji, "card", cardImage(deck, cardIndex + 1)));
    stack.append(behind);
  }
  const current = node("article", "panel card current");
  const copy = node("div", "card-copy");
  const title = node("h2", "", card.title);
  copy.append(title);
  if (card.place) {
    const place = node("div", "place");
    const pin = node("span", "emoji", "📍");
    pin.setAttribute("aria-hidden", "true");
    place.append(pin, node("span", "", card.place));
    copy.append(place);
  }
  copy.append(node("p", "", card.caption));
  const stamp = node("div", "stamp");
  stamp.setAttribute("aria-hidden", "true");
  current.append(art(card.emoji, "card", cardImage(deck, cardIndex)), copy, stamp);
  stack.append(current);

  const controls = node("div", "votes");
  const back = backRow();
  let committed = false;
  function commit(direction, x = 0, y = 0) {
    if (committed) return;
    committed = true;
    state.votes[step.key] = direction;
    state.step += 1;
    save();
    if (navigator.vibrate) navigator.vibrate(direction === "up" ? 22 : 12);
    controls.querySelectorAll("button").forEach((element) => { element.disabled = true; });
    back.querySelector("button").disabled = true;
    stamp.dataset.direction = direction;
    stamp.textContent = deck.labels[direction];
    stamp.style.opacity = "1";
    if (reducedMotion.matches) {
      render(true);
      return;
    }
    const distance = stack.offsetWidth + 90;
    const destination = {
      left: [-distance, y, -20],
      right: [distance, y, 20],
      up: [x, -current.offsetHeight - 120, 0],
    }[direction];
    const animation = current.animate([
      { transform: current.style.transform || "none", opacity: 1 },
      { transform: `translate(${destination[0]}px, ${destination[1]}px) rotate(${destination[2]}deg)`, opacity: 0 },
    ], { duration: 185, easing: "ease-in", fill: "forwards" });
    animation.finished.then(() => render(true));
  }

  for (const direction of ["left", "up", "right"]) {
    const action = button("", "vote vote--" + direction, () => commit(direction));
    const icon = node("span", "vote-icon", ICONS[direction]);
    icon.setAttribute("aria-hidden", "true");
    action.append(icon, node("span", "", deck.labels[direction]));
    controls.append(action);
  }

  attachDrag(current, stamp, deck.labels, commit, () => committed);
  section.append(header, track(deckIndex), node("h1", "deck-title", deck.title), stack, controls, back);
  return section;
}

function attachDrag(card, stamp, labels, commit, isCommitted) {
  let drag;
  let snap;
  const rotation = (x) => Math.max(-18, Math.min(18, x / 10));
  const directionOf = (x, y) => {
    if (Math.abs(x) >= Math.abs(y)) return x < 0 ? "left" : "right";
    return y < 0 ? "up" : null;
  };

  card.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || drag || isCommitted()) return;
    snap?.cancel();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    card.setPointerCapture(event.pointerId);
    card.classList.add("dragging");
  });

  card.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    const direction = directionOf(x, y);
    const strength = direction === "up" ? -y : Math.abs(x);
    if (!reducedMotion.matches) {
      card.style.transform = `translate(${x}px, ${y}px) rotate(${rotation(x)}deg)`;
    }
    if (direction) {
      stamp.dataset.direction = direction;
      stamp.textContent = labels[direction];
    }
    stamp.style.opacity = direction ? String(Math.max(0, Math.min(1, (strength - 12) / 55))) : "0";
  });

  const finish = (event) => {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    const direction = directionOf(x, y);
    drag = null;
    card.classList.remove("dragging");
    const distance = direction === "up" ? -y : Math.abs(x);
    const threshold = direction === "up" ? 68 : Math.min(90, card.offsetWidth * .23);
    if (event.type === "pointerup" && direction && distance >= threshold && !isCommitted()) {
      commit(direction, x, y);
      return;
    }
    if (isCommitted()) return;
    if (card.style.transform && !reducedMotion.matches) {
      snap = card.animate([{ transform: card.style.transform }, { transform: "none" }], {
        duration: 135, easing: "ease-out",
      });
    }
    card.style.transform = "";
    stamp.style.opacity = "0";
  };

  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    card.addEventListener(event, finish);
  }
}

function pickScreen({ deck }) {
  const section = screen(deck.pickOne.title);
  const form = node("form", "panel form-panel");
  const options = node("fieldset", "options");
  options.setAttribute("aria-label", deck.title);
  const submit = button("Дальше", "primary");
  submit.type = "submit";
  submit.disabled = state.pick === null;
  deck.cards.forEach((card, index) => {
    const label = node("label", "option");
    const emoji = node("span", "emoji", card.emoji);
    emoji.setAttribute("aria-hidden", "true");
    const radio = node("input");
    radio.type = "radio";
    radio.name = "language";
    radio.value = index;
    radio.checked = state.pick === index;
    label.append(emoji, node("span", "", card.title), radio);
    options.append(label);
  });
  options.addEventListener("change", (event) => {
    state.pick = Number(event.target.value);
    submit.disabled = false;
    save();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.pick !== null) next();
  });
  form.append(node("h1", "", deck.pickOne.title), node("p", "", deck.pickOne.text), options, submit);
  section.append(form, backRow());
  return section;
}

function questionScreen({ question, index }) {
  const section = screen(question.q);
  const form = node("form", "panel form-panel");
  const title = node("h1", "", question.q);
  title.id = "question";
  const input = node("textarea");
  input.setAttribute("aria-labelledby", title.id);
  input.placeholder = question.placeholder;
  input.value = state.answers[question.id] || "";
  input.addEventListener("input", () => {
    state.answers[question.id] = input.value;
    save();
  });
  const actions = node("div", "question-actions");
  const submit = button("Дальше", "primary");
  submit.type = "submit";
  actions.append(submit, button("Пропустить", "quiet", () => {
    delete state.answers[question.id];
    next();
  }));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    next();
  });
  form.append(node("p", "card-count", "Вопрос " + (index + 1) + " из " + content.questions.length),
    title, input, actions);
  section.append(form, backRow());
  return section;
}

function groupsFor(deck) {
  return ["up", "right", "left"].map((direction) => ({
    direction,
    heading: ICONS[direction] + (deck.id === "flags" ? " " + deck.labels[direction] : ""),
    titles: deck.cards
      .filter((card) => state.votes[cardKey(deck, card)] === direction)
      .map((card) => card.title),
  }));
}

function summary() {
  const decks = content.decks.map((deck) => ({ deck, groups: groupsFor(deck) }));
  const favorites = decks.filter(({ deck }) => deck.id !== "flags")
    .flatMap(({ groups }) => groups[0].titles).slice(0, 5);
  const love = content.decks.find((deck) => deck.pickOne);
  const language = love?.cards[state.pick];
  const answers = content.questions.map(({ id, q }) => ({ q, answer: state.answers[id]?.trim() }));
  return { decks, favorites, language, answers, love };
}

function messageFor({ decks, favorites, language, answers, love }) {
  const header = [`#swipe ${content.slug} ${content.token}`, content.final.title];
  if (favorites.length) header.push("⭐ Суперлайки: " + favorites.join(" · "));
  const sections = (includeLeft) => decks.map(({ deck, groups }) => {
    const lines = groups.filter(({ direction, titles }) =>
      titles.length && (includeLeft || direction !== "left"))
      .map(({ heading, titles }) => heading + ": " + titles.join(" · "));
    return lines.length ? deck.emoji + " " + deck.title + "\n" + lines.join("\n") : "";
  });
  const languageLine = language ? "💌 " + love.title + ": " + language.title : "";
  const parts = (includeLeft) => [header.join("\n"), ...sections(includeLeft), languageLine].filter(Boolean);
  const answered = answers.filter(({ answer }) => answer);
  const questions = (limit) => answered.length ? "💬 Ответы\n" + answered.map(({ q, answer }) =>
    q + "\n" + clip(answer, limit)).join("\n") : "";
  const combine = (base, replies) => [...base, replies].filter(Boolean).join("\n\n");

  const full = combine(parts(true), questions(Infinity));
  if (full.length <= TELEGRAM_LIMIT) return full;
  const compact = parts(false);
  const shortened = combine(compact, questions(Infinity));
  if (shortened.length <= TELEGRAM_LIMIT) return shortened;

  let low = 0;
  let high = TELEGRAM_LIMIT;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (combine(compact, questions(mid)).length <= TELEGRAM_LIMIT) low = mid;
    else high = mid - 1;
  }
  return clip(combine(compact, questions(low)), TELEGRAM_LIMIT);
}

function clip(text, limit) {
  if (text.length <= limit) return text;
  return text.slice(0, Math.max(0, limit - 1)).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + "…";
}

function telegramUrl(message) {
  const encoded = encodeURIComponent(message.toWellFormed ? message.toWellFormed() : message);
  return "https://t.me/" + content.sendTo + "?text=" + encoded;
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 2000);
}

async function copyMessage(message) {
  try {
    await navigator.clipboard.writeText(message);
  } catch {
    const field = node("textarea");
    field.value = message;
    field.style.cssText = "position:fixed;left:0;top:0;opacity:0";
    field.readOnly = true;
    const active = document.activeElement;
    document.body.append(field);
    field.select();
    field.setSelectionRange(0, message.length);
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      // The browser may also deny the fallback clipboard method.
    } finally {
      field.remove();
      active?.focus();
    }
    if (!copied) {
      notify("Не удалось скопировать");
      return;
    }
  }
  notify("Скопировано");
}

function hearts() {
  const layer = node("div", "confetti");
  layer.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 15; index += 1) {
    const heart = node("span", "", index % 3 === 0 ? "✦" : "♥");
    const left = index % 2 === 0 ? 5 + (index * 7) % 29 : 67 + (index * 7) % 27;
    heart.style.cssText = `--left:${left}%;--top:${12 + (index * 17) % 68}%;--size:${10 + (index * 3) % 13}px;--delay:${index * 19}ms;--angle:${(index * 11) % 57 - 28}deg;--heart-color:${index % 2 ? "#ae3867" : "#a95d44"}`;
    layer.append(heart);
  }
  return layer;
}

function summaryPanel(title) {
  const panel = node("section", "panel summary-panel");
  panel.append(node("h2", "", title));
  return panel;
}

function finalScreen() {
  const section = screen(content.final.title, "final");
  const result = summary();
  const message = messageFor(result);
  const hero = node("div", "panel final-hero centered");
  const graphic = art("💘", "final");
  graphic.append(hearts());
  const copy = node("div", "cover-copy");
  copy.append(node("h1", "", content.final.title), node("strong", "", content.final.subtitle),
    node("p", "", content.final.text));
  hero.append(graphic, copy);
  const actions = node("div", "final-actions");
  const send = node("a", "primary", content.final.button);
  send.href = telegramUrl(message);
  send.target = "_blank";
  send.rel = "noopener noreferrer";
  send.addEventListener("click", () => copyMessage(message));
  actions.append(send, button("Скопировать", "secondary", () => copyMessage(message)),
    node("p", "hint send-help", "Если поле в Telegram пустое — вставь ответы и отправь."));
  section.append(hero, actions);

  const top = summaryPanel("⭐ Топ-суперлайки");
  if (result.favorites.length) {
    const list = node("ul");
    result.favorites.forEach((title) => list.append(node("li", "", title)));
    top.append(list);
  } else {
    top.append(node("p", "", "Пока без суперлайков"));
  }
  section.append(top);
  result.decks.forEach(({ deck, groups }) => {
    const panel = summaryPanel(deck.emoji + " " + deck.title);
    const lists = node("div", "deck-summary");
    groups.forEach(({ direction, heading, titles }) => {
      const line = node("div", "summary-line");
      const label = node("strong");
      if (direction === "left") {
        label.append(node("span", "summary-cross", ICONS.left), heading.slice(ICONS.left.length));
      } else {
        label.textContent = heading;
      }
      line.append(label, node("p", "", titles.join(" · ") || "—"));
      lists.append(line);
    });
    panel.append(lists);
    section.append(panel);
  });

  if (result.language) {
    const language = summaryPanel("💌 " + result.love.title);
    language.append(node("p", "", result.language.emoji + " " + result.language.title));
    section.append(language);
  }
  const replies = summaryPanel("💬 Ответы");
  result.answers.forEach(({ q, answer }) => replies.append(
    node("h3", "", q), node("p", "", answer || "Пропущено")));
  const footer = node("div", "final-footer");
  footer.append(backButton(), button("Пройти заново", "quiet restart", () => {
    state = freshState();
    go(0);
  }));
  section.append(replies, footer, photoCredits());
  return section;
}

const screens = {
  intro: introScreen, deck: deckScreen, card: cardScreen,
  pick: pickScreen, question: questionScreen, final: finalScreen,
};

function render(focusTitle = false) {
  const step = steps[state.step];
  app.dataset.screen = step.kind;
  app.dataset.deck = step.deck?.id || "";
  app.replaceChildren(screens[step.kind](step));
  preloadCards(state.step);
  if (focusTitle) {
    const title = app.querySelector(step.kind === "card" ? "article .card-copy h2" : "h1");
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function cardKey(deck, card) {
  return deck.id + "/" + card.title;
}

async function start() {
  try {
    const response = await fetch("./content.json" + location.search, {cache: "no-cache"});
    if (!response.ok) throw new Error("Cannot load content");
    content = await response.json();
    steps = [{ kind: "intro" }];
    content.decks.forEach((deck, deckIndex) => {
      steps.push({ kind: "deck", deck, deckIndex });
      deck.cards.forEach((card, cardIndex) => steps.push({
        kind: "card", deck, deckIndex, card, cardIndex, key: cardKey(deck, card),
      }));
      if (deck.pickOne) steps.push({ kind: "pick", deck });
    });
    content.questions.forEach((question, index) => steps.push({ kind: "question", question, index }));
    steps.push({ kind: "final" });
    state = loadState();
    document.title = content.intro.title;
    render();
  } catch {
    const panel = node("div", "panel form-panel");
    panel.append(node("h1", "", "Не удалось открыть игру"),
      button("Попробовать ещё раз", "primary", () => location.reload()));
    app.replaceChildren(panel);
  } finally {
    app.setAttribute("aria-busy", "false");
  }
}

start();
