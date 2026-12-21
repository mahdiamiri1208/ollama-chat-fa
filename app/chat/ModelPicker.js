import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

// Splits "gpt-oss:20b" into a name and a small tag chip.
function ModelLabel({ id }) {
  const cut = id.lastIndexOf(":");
  const name = cut > 0 ? id.slice(0, cut) : id;
  const tag = cut > 0 ? id.slice(cut + 1) : "";
  return (
    <span className="model-label" dir="ltr" title={id}>
      <span className="model-name">{name}</span>
      {tag && <span className="model-tag">{tag}</span>}
    </span>
  );
}

// Custom listbox: the popup of a native <select> cannot be themed, so this
// renders its own menu that follows the design tokens and the RTL layout.
export function ModelPicker({ models, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  function openMenu() {
    setActive(Math.max(0, models.indexOf(value)));
    setOpen(true);
  }

  function closeMenu(refocus) {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  }

  function choose(model) {
    onChange(model);
    closeMenu(true);
  }

  // Move focus into the list when it opens.
  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e) {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Never keep the menu open while a response is being generated.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  // Keep the highlighted option visible inside the scrollable list.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[active];
    if (!list || !item) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight;
  }, [active, open]);

  function onButtonKeyDown(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openMenu();
    }
  }

  function onListKeyDown(e) {
    const last = models.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((i) => (i >= last ? 0 : i + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((i) => (i <= 0 ? last : i - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(last);
        break;
      case "Enter":
        e.preventDefault();
        choose(models[active]);
        break;
      case "Escape":
        e.preventDefault();
        closeMenu(true);
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  }

  return (
    <div className="model-picker" ref={rootRef}>
      <button
        ref={btnRef}
        className={`model-btn ${open ? "open" : ""}`}
        type="button"
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={onButtonKeyDown}
        disabled={disabled}
        aria-label="انتخاب مدل"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
      >
        <ModelLabel id={value} />
        <Icon.Chevron className="chev" />
      </button>

      {open && (
        <ul
          id={listId}
          ref={listRef}
          className="model-menu"
          role="listbox"
          tabIndex={-1}
          aria-label="مدل‌های موجود"
          aria-activedescendant={`${listId}-${active}`}
          onKeyDown={onListKeyDown}
        >
          {models.map((m, i) => (
            <li
              key={m}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={m === value}
              className={`model-option ${i === active ? "active" : ""} ${
                m === value ? "selected" : ""
              }`}
              onPointerMove={() => setActive(i)}
              onClick={() => choose(m)}
            >
              <ModelLabel id={m} />
              {m === value && <Icon.Check className="tick" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
