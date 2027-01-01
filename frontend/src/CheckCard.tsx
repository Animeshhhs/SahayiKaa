import { useEffect, useRef } from "react";
import { EMPTY, toQueueItem } from "../../extension/src/draft.ts";
import css from "../../extension/src/panel.css?inline";
import { createReview } from "../../extension/src/review.ts";
import type { CheckedCard, UploadDetails } from "./api";

type Props = {
  upload: UploadDetails;
  onApprove: (checked: CheckedCard) => Promise<void>;
  onClose: () => void;
};

/**
 * The same checking form as in the assistant's chat, so both places have the same rules.
 * It is plain JavaScript and not React, so it is put inside an empty div.
 */
export default function CheckCard({ upload, onApprove, onClose }: Props) {
  const place = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A "shadow root" keeps the chat's styles and the website's styles apart.
    const root = place.current!.shadowRoot ?? place.current!.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = css;
    const { unsure, ...draft } = upload.result?.reading ?? { ...EMPTY, unsure: [] };
    const form = createReview({
      photos: upload.photos,
      draft,
      unsure,
      startLabel: "All correct, save",
      backup: upload.result?.backup,
      onDone: (checked) => {
        const { card, aadhaar } = toQueueItem(checked, "");
        return onApprove({ card, aadhaar });
      },
      onCancel: onClose,
    });
    root.replaceChildren(style, form);
  }, [upload]);

  return <div ref={place} className="check" />;
}
