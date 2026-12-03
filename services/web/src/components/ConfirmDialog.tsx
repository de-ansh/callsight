import { useEffect, useId, useRef } from "react";

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  state,
  onClose,
}: {
  state: ConfirmState | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const openedWithState = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (state && !dialog.open) {
      dialog.returnValue = "";
      openedWithState.current = true;
      dialog.showModal();
    } else if (!state && dialog.open) {
      openedWithState.current = false;
      dialog.close("");
    }
  }, [state]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Fallback light-dismiss when closedby="any" is unsupported (e.g. Safari)
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dialog.close("cancel");
      }
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    const value = dialog?.returnValue || "";
    if (dialog) dialog.returnValue = "";
    const wasConfirm = value === "confirm";
    const action = state?.onConfirm;
    onClose();
    if (wasConfirm && action) {
      void action();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={handleClose}
    >
      {state && (
        <>
          <h1 id={titleId}>{state.title}</h1>
          <p>{state.message}</p>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn"
              autoFocus
              onClick={() => dialogRef.current?.close("cancel")}
            >
              Cancel
            </button>
            <button
              type="button"
              className={state.danger ? "btn danger" : "btn primary"}
              onClick={() => dialogRef.current?.close("confirm")}
            >
              {state.confirmLabel || "Confirm"}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
