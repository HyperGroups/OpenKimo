/** Dispatched on `window` to append or replace the chat composer text (see ChatPromptComposer). */
export const COMPOSER_INSERT_EVENT = "kimi:composer-insert" as const;

export type ComposerInsertDetail = {
  text: string;
  mode?: "append" | "replace";
};

export function emitComposerInsert(detail: ComposerInsertDetail): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<ComposerInsertDetail>(COMPOSER_INSERT_EVENT, {
      detail,
    }),
  );
}
