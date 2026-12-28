// Lets the ANM move the assistant anywhere on the screen. The chat box follows her.

export type Spot = { x: number; y: number }; // the assistant's top left corner
type Size = { width: number; height: number };

const SIZE = 96; // her size
const EDGE = 16; // space kept free at the edges of the screen
const GAP = 12; // space between her and the chat box
const MOVE = 5; // a smaller movement is a click, not a drag

const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(value, Math.max(low, high)));

/** Where to put the assistant and the chat box, so that both stay fully on the screen. */
export function layout(spot: Spot | null, screen: Size) {
  const lowest = screen.height - SIZE - EDGE;
  const assistant = {
    x: between(EDGE, spot?.x ?? EDGE, screen.width - SIZE - EDGE), // starts at the bottom left
    y: between(EDGE, spot?.y ?? lowest, lowest),
  };
  const onRight = assistant.x + SIZE / 2 > screen.width / 2;
  const isLow = assistant.y + SIZE / 2 > screen.height / 2;

  let width = Math.min(350, screen.width - 2 * EDGE);
  const room = (isLow ? assistant.y : screen.height - assistant.y - SIZE) - GAP - EDGE;
  let height = Math.min(500, room);
  let x = onRight ? assistant.x + SIZE - width : assistant.x;
  let y = isLow ? assistant.y - GAP - height : assistant.y + SIZE + GAP;
  if (room < 360) {
    // Too little space above or below her, so the chat box goes beside her.
    const beside = (onRight ? assistant.x : screen.width - assistant.x - SIZE) - GAP - EDGE;
    width = Math.min(width, Math.max(280, beside));
    height = Math.min(500, screen.height - 2 * EDGE);
    x = onRight ? assistant.x - GAP - width : assistant.x + SIZE + GAP;
    y = between(EDGE, assistant.y + SIZE / 2 - height / 2, screen.height - height - EDGE);
  }
  x = between(EDGE, x, screen.width - width - EDGE);
  return { assistant, onRight, chat: { x, y, width, height } };
}

/** Make her move when `handles` (she herself, or the chat's title bar) are dragged. */
export function makeDraggable(mascot: HTMLElement, chat: HTMLElement, handles: HTMLElement[]) {
  let spot: Spot | null = null;
  let dragged = false;

  function place() {
    const { clientWidth, clientHeight } = document.documentElement;
    // On a page in "quirks" mode clientHeight is the whole page, so use the smaller one.
    const height = Math.min(clientHeight, innerHeight);
    const now = layout(spot, { width: clientWidth, height });
    mascot.style.left = `${now.assistant.x}px`;
    mascot.style.top = `${now.assistant.y}px`;
    mascot.classList.toggle("on-right", now.onRight);
    chat.style.left = `${now.chat.x}px`;
    chat.style.top = `${now.chat.y}px`;
    chat.style.width = `${now.chat.width}px`;
    chat.style.height = `${now.chat.height}px`;
    return now.assistant;
  }

  for (const handle of handles) {
    handle.addEventListener("pointerdown", (down) => {
      dragged = false;
      const button = (down.target as HTMLElement).closest("button");
      if (down.button !== 0 || (button && button !== handle)) return; // Stop and ✕ still work
      const from = place();
      handle.setPointerCapture(down.pointerId); // follow even a fast mouse that slips off her

      const move = (event: PointerEvent) => {
        const dx = event.clientX - down.clientX;
        const dy = event.clientY - down.clientY;
        if (!dragged && Math.hypot(dx, dy) < MOVE) return;
        dragged = true;
        spot = { x: from.x + dx, y: from.y + dy };
        place();
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        if (!dragged) return;
        spot = place(); // where she really is, not outside the screen
        chrome.storage.local.set({ spot });
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    });
  }

  addEventListener("resize", place);
  place();
  chrome.storage.local.get("spot").then((saved) => {
    spot = (saved.spot as Spot) ?? null;
    place();
  });

  /** True if the click that just happened was the end of a drag. */
  return () => dragged;
}
