// The assistant and her chat box. She only shows things here; work.ts decides what happens.
//
// Everything is inside a "shadow root", so U-WIN's styles and ours do not mix.

import { makeDraggable } from "./drag.ts";
import { make } from "./make.ts";
import css from "./panel.css";
import { hideAadhaar } from "./text.ts";
import type { QueueItem } from "./types.ts";

export type Mood = "ready" | "searching" | "your-turn" | "saved" | "needs-help";

const MOOD_TEXT: Record<Mood, string> = {
  ready: "Ready",
  searching: "Working…",
  "your-turn": "Your turn",
  saved: "Saved and checked",
  "needs-help": "Needs your help",
};

type Handlers = {
  onOpen: () => void;
  onLogin: (username: string, password: string) => void;
  onStart: (item: QueueItem) => void;
  onStop: () => void;
  onPhotos: (files: File[]) => void;
  onTyped: (text: string) => void; // when no question is waiting
};

export type Panel = ReturnType<typeof createPanel>;

/** "Rohan Kumar|0102" is shown as "Rohan Kumar (ID ending 0102)". */
function showOption(option: string): string {
  const [name, detail] = option.split("|");
  if (!detail) return name;
  return detail.length === 4 ? `${name} (ID ending ${detail})` : `${name} (${detail} years)`;
}

export function createPanel(handlers: Handlers) {
  let answer: ((text: string) => void) | null = null; // set while a question is waiting

  const picture = make("img", { alt: "", width: 84, height: 84, draggable: false });
  const badge = make("span", { className: "badge" });
  const mascot = make(
    "button",
    { className: "mascot", ariaLabel: "Open Sahayika" },
    picture,
    badge,
  );

  const mood = make("span", { className: "mood", role: "status" });
  const stop = make(
    "button",
    { className: "stop", hidden: true, onclick: handlers.onStop },
    "Stop",
  );
  const close = make("button", { className: "close", ariaLabel: "Close Sahayika" }, "✕");
  const top = make("header", {}, make("strong", {}, "Sahayika"), mood, stop, close);
  const progress = make("div", { className: "progress", role: "status", hidden: true });
  const log = make("div", { className: "log", role: "log" });
  const options = make("div", { className: "options" });

  const box = make("input", {
    placeholder: "Type here",
    ariaLabel: "Message",
    autocomplete: "off",
  });
  const typing = make("form", { className: "typing" }, box, make("button", {}, "Send"));

  // The real file button is hidden, because it cannot be styled.
  const files = make("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  files.onchange = () => {
    handlers.onPhotos([...files.files!]);
    files.value = ""; // so the same photo can be chosen again
  };
  const addCard = make(
    "button",
    { className: "add-card", hidden: true, onclick: () => files.click() },
    "📷 Add card",
  );

  const chat = make(
    "section",
    { hidden: true, ariaLabel: "Sahayika chat" },
    top,
    progress,
    log,
    options,
    addCard,
    files,
    typing,
  );

  const host = make("div", { id: "sahayika" });
  host.attachShadow({ mode: "open" }).append(make("style", {}, css), chat, mascot);
  document.documentElement.append(host);

  function show(open: boolean) {
    chat.hidden = !open;
    mascot.ariaLabel = open ? "Close Sahayika" : "Open Sahayika";
    if (open) handlers.onOpen();
  }
  const wasDragged = makeDraggable(mascot, chat, [mascot, top]);
  mascot.onclick = (event) => {
    // A key press is also a click, but its `detail` is 0. It is never the end of a drag.
    if (event.detail === 0 || !wasDragged()) show(chat.hidden === true);
  };
  close.onclick = () => show(false);

  // She can also drop photos on the chat or on the assistant.
  for (const place of [chat, mascot]) {
    place.addEventListener("dragover", (event) => event.preventDefault());
    place.addEventListener("drop", (event) => {
      event.preventDefault();
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (chat.hidden) show(true);
      if (dropped.length) handlers.onPhotos(dropped);
    });
  }

  function add(element: HTMLElement) {
    log.append(element);
    log.scrollTop = log.scrollHeight;
  }

  function sayAs(who: "assistant" | "you", text: string) {
    add(make("p", { className: who }, text));
  }

  function reply(text: string) {
    sayAs("you", hideAadhaar(showOption(text)).shown);
    options.replaceChildren();
    const send = answer;
    answer = null;
    if (send) send(text);
    else handlers.onTyped(text);
  }

  typing.onsubmit = (event) => {
    event.preventDefault();
    const text = box.value.trim();
    box.value = "";
    if (text) reply(text);
  };

  const panel = {
    say: (text: string) => sayAs("assistant", text),

    setMood(next: Mood) {
      picture.src = chrome.runtime.getURL(`assets/mascot/${next}.svg`);
      mood.textContent = MOOD_TEXT[next];
      badge.textContent = MOOD_TEXT[next];
      badge.hidden = next === "ready" || next === "searching";
      mascot.dataset.mood = next;
    },

    /** "Step 1 of 3: Mother" above the chat. Empty hides it. */
    setProgress(text: string) {
      progress.textContent = text;
      progress.hidden = !text;
    },

    /** Ask something and wait for a button or a typed answer. */
    ask(message: string, choices: string[]): Promise<string> {
      panel.say(message);
      options.replaceChildren(
        ...choices.map((choice) =>
          make("button", { onclick: () => reply(choice) }, showOption(choice)),
        ),
      );
      log.scrollTop = log.scrollHeight;
      if (!choices.length) box.focus();
      return new Promise((done) => (answer = done));
    },

    /** Say something with buttons, without waiting. A button does the same as typing its text. */
    offer(message: string, choices: string[]) {
      panel.say(message);
      options.replaceChildren(
        ...choices.map((choice) => make("button", { onclick: () => reply(choice) }, choice)),
      );
    },

    /** Forget a waiting question, for example after Stop. */
    cancelQuestion() {
      const send = answer;
      answer = null;
      options.replaceChildren();
      send?.("");
    },

    setWorking(working: boolean) {
      stop.hidden = !working;
    },

    showLogin() {
      const name = make("input", { ariaLabel: "Username", placeholder: "Username" });
      const password = make("input", {
        ariaLabel: "Password",
        placeholder: "Password",
        type: "password",
      });
      const form = make(
        "form",
        { className: "card" },
        make("b", {}, "Sign in to Sahayika"),
        make("small", {}, "Use your Sahayika login here, not your U-WIN password."),
        name,
        password,
        make("button", {}, "Sign in"),
      );
      form.onsubmit = (event) => {
        event.preventDefault();
        handlers.onLogin(name.value, password.value);
        password.value = "";
      };
      log.replaceChildren(form);
    },

    showQueue(items: QueueItem[], done: string[]) {
      for (const item of items) {
        const isDone = done.includes(item.id);
        const start = make("button", { onclick: () => handlers.onStart(item) });
        start.textContent = isDone ? "Check again" : "Start";
        start.ariaLabel = `${start.textContent} ${item.card.child_name}`;
        const title =
          (item.card.child_name || `Baby of ${item.card.mother_name}`) + (isDone ? " ✓ Done" : "");
        add(
          make(
            "div",
            { className: "card" },
            make("b", {}, title),
            make("small", {}, item.note),
            start,
          ),
        );
      }
    },

    /** Only after signing in. */
    allowPhotos(allowed: boolean) {
      addCard.hidden = !allowed;
    },

    /** Put a form in the chat, starting at its top. */
    show(form: HTMLElement) {
      add(form);
      form.scrollIntoView({ block: "start" });
    },

    clear: () => log.replaceChildren(),
  };
  panel.setMood("ready");
  return panel;
}
