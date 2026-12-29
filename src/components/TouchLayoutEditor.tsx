import { useRef, useState } from 'react';

export type TouchBtnId = 'dpad' | 'interact' | 'drop' | 'phone' | 'cash';

export interface TouchBtnPos {
  x: number; // viewport % center X (0..100)
  y: number; // viewport % center Y (0..100)
  scale: number; // 0.75..1.35
}

export type TouchLayoutMap = Record<TouchBtnId, TouchBtnPos>;

const STORAGE_KEY = 'moul_lhanout_touch_layout_v1';

export const DEFAULT_TOUCH_LAYOUT: TouchLayoutMap = {
  dpad: { x: 18, y: 74, scale: 1 },
  interact: { x: 84, y: 70, scale: 1 },
  drop: { x: 84, y: 84, scale: 1 },
  phone: { x: 84, y: 55, scale: 1 },
  cash: { x: 69, y: 70, scale: 1 },
};

const BTN_META: Record<TouchBtnId, { label: string; glyph: string }> = {
  dpad: { label: 'الحركة', glyph: '✛' },
  interact: { label: 'خد / عطي', glyph: 'E' },
  drop: { label: 'رجع', glyph: 'Q' },
  phone: { label: 'التيليفون', glyph: '📱' },
  cash: { label: 'لا كيس', glyph: '💰' },
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function clampTouchPos(id: TouchBtnId, pos: TouchBtnPos): TouchBtnPos {
  const scale = clamp(Number.isFinite(pos.scale) ? pos.scale : 1, 0.75, 1.35);
  const padX = id === 'dpad' ? 14 * scale : 7 * scale;
  const padY = id === 'dpad' ? 12 * scale : 7 * scale;
  return {
    x: Math.round(clamp(Number.isFinite(pos.x) ? pos.x : DEFAULT_TOUCH_LAYOUT[id].x, padX, 100 - padX) * 10) / 10,
    y: Math.round(clamp(Number.isFinite(pos.y) ? pos.y : DEFAULT_TOUCH_LAYOUT[id].y, padY + 8, 100 - padY) * 10) / 10,
    scale: Math.round(scale * 100) / 100,
  };
}

export function cloneLayout(layout: TouchLayoutMap): TouchLayoutMap {
  return {
    dpad: { ...layout.dpad },
    interact: { ...layout.interact },
    drop: { ...layout.drop },
    phone: { ...layout.phone },
    cash: { ...layout.cash },
  };
}

export function loadTouchLayout(): TouchLayoutMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneLayout(DEFAULT_TOUCH_LAYOUT);
    const parsed = JSON.parse(raw) as Partial<TouchLayoutMap>;
    const out = cloneLayout(DEFAULT_TOUCH_LAYOUT);
    (Object.keys(DEFAULT_TOUCH_LAYOUT) as TouchBtnId[]).forEach((id) => {
      const entry = parsed[id];
      if (entry && typeof entry === 'object') {
        out[id] = clampTouchPos(id, entry);
      }
    });
    return out;
  } catch {
    return cloneLayout(DEFAULT_TOUCH_LAYOUT);
  }
}

export function saveTouchLayout(layout: TouchLayoutMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface TouchLayoutEditorProps {
  initialLayout: TouchLayoutMap;
  onSave: (next: TouchLayoutMap) => void;
  onCancel: () => void;
}

export function TouchLayoutEditor({
  initialLayout,
  onSave,
  onCancel,
}: TouchLayoutEditorProps) {
  const [draft, setDraft] = useState<TouchLayoutMap>(() => cloneLayout(initialLayout));
  const [selectedId, setSelectedId] = useState<TouchBtnId>('interact');
  const dragRef = useRef<{
    id: TouchBtnId;
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const handlePointerDown = (id: TouchBtnId) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const cur = draft[id];
    const centerPxX = (cur.x / 100) * vw;
    const centerPxY = (cur.y / 100) * vh;
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      offsetX: e.clientX - centerPxX,
      offsetY: e.clientY - centerPxY,
    };
    setSelectedId(id);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture environments
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const nextX = ((e.clientX - drag.offsetX) / vw) * 100;
    const nextY = ((e.clientY - drag.offsetY) / vh) * 100;
    setDraft((prev) => ({
      ...prev,
      [drag.id]: clampTouchPos(drag.id, {
        ...prev[drag.id],
        x: nextX,
        y: nextY,
      }),
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const adjustScale = (delta: number) => {
    setDraft((prev) => ({
      ...prev,
      [selectedId]: clampTouchPos(selectedId, {
        ...prev[selectedId],
        scale: prev[selectedId].scale + delta,
      }),
    }));
  };

  const handleReset = () => {
    setDraft(cloneLayout(DEFAULT_TOUCH_LAYOUT));
  };

  const selectedPos = draft[selectedId];

  return (
    <section
      id="touch-layout-editor"
      className="layout-editor-overlay"
      role="dialog"
      aria-label="تحريك وتخصيص الأزرار"
    >
      {/* Floating compact top toolbar */}
      <div className="layout-editor-bar">
        <div className="layout-editor-title">
          <strong>تحريك الأزرار</strong>
          <span>جرّب تحرك أي زر بصبعك ولا بالماوس</span>
        </div>

        <div className="layout-editor-scale">
          <button
            type="button"
            className="layout-scale-btn"
            aria-label="صغّر الزر"
            onClick={() => adjustScale(-0.1)}
          >
            −
          </button>
          <span className="layout-scale-val">
            {BTN_META[selectedId].label}: {Math.round(selectedPos.scale * 100)}%
          </span>
          <button
            type="button"
            className="layout-scale-btn"
            aria-label="كبّر الزر"
            onClick={() => adjustScale(0.1)}
          >
            +
          </button>
        </div>

        <div className="layout-editor-actions">
          <button
            type="button"
            id="btn-layout-save"
            className="layout-btn save"
            onClick={() => onSave(cloneLayout(draft))}
          >
            حفظ
          </button>
          <button
            type="button"
            id="btn-layout-reset"
            className="layout-btn reset"
            onClick={handleReset}
          >
            إعادة
          </button>
          <button
            type="button"
            id="btn-layout-cancel"
            className="layout-btn cancel"
            onClick={onCancel}
          >
            إلغاء
          </button>
        </div>
      </div>

      {/* Draggable button previews */}
      {(Object.keys(DEFAULT_TOUCH_LAYOUT) as TouchBtnId[]).map((id) => {
        const pos = draft[id];
        const isSelected = id === selectedId;
        return (
          <div
            key={id}
            className={`layout-drag-item${id === 'dpad' ? ' is-dpad' : ''}${isSelected ? ' selected' : ''}`}
            style={{
              left: `${pos.x}%`,
              top: `${pos.y}%`,
              transform: `translate(-50%, -50%) scale(${pos.scale})`,
            }}
            onPointerDown={handlePointerDown(id)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {id === 'dpad' ? (
              <div className="analog-joystick preview">
                <div className="analog-ring">
                  <span className="analog-dot top" />
                  <span className="analog-dot right" />
                  <span className="analog-dot bottom" />
                  <span className="analog-dot left" />
                </div>
                <div className="analog-thumb" />
              </div>
            ) : (
              <div
                className={`touch-act preview${id === 'interact' ? ' primary' : ''}${id === 'phone' ? ' phone' : ''}${id === 'cash' ? ' cash' : ''}`}
              >
                {BTN_META[id].glyph}
              </div>
            )}
            <span className="layout-item-tag">{BTN_META[id].label}</span>
          </div>
        );
      })}
    </section>
  );
}
