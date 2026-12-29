import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

interface AnalogJoystickProps {
  onChange: (x: number, y: number) => void;
  style?: CSSProperties;
  className?: string;
}

const MAX_RADIUS = 44;
const DEADZONE = 0.12;

export function AnalogJoystick({ onChange, style, className }: AnalogJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const radiusRef = useRef<number>(MAX_RADIUS);
  const scaleRef = useRef<number>(1);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    return () => {
      onChange(0, 0);
    };
  }, [onChange]);

  const updateFromPoint = (clientX: number, clientY: number) => {
    const scale = Math.max(0.4, scaleRef.current);
    const dx = (clientX - centerRef.current.x) / scale;
    const dy = (clientY - centerRef.current.y) / scale;
    const dist = Math.hypot(dx, dy);
    const maxR = Math.max(24, radiusRef.current);

    let clampedX = dx;
    let clampedY = dy;
    let normDist = dist / maxR;

    if (dist > maxR) {
      const scale = maxR / dist;
      clampedX = dx * scale;
      clampedY = dy * scale;
      normDist = 1;
    }

    setKnob({ x: clampedX, y: clampedY, active: true });

    if (normDist < DEADZONE) {
      onChange(0, 0);
      return;
    }

    const scaled = (normDist - DEADZONE) / (1 - DEADZONE);
    const ux = dist > 0.001 ? dx / dist : 0;
    const uy = dist > 0.001 ? dy / dist : 0;
    // Screen Y grows down, game forward Y grows up
    onChange(ux * scaled, -uy * scaled);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onChange(0, 0);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();

    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    centerRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    // Measure effective transform scale & unscaled radius so knob follows finger accurately
    const localW = base.offsetWidth || rect.width;
    const effScale = localW > 0 ? rect.width / localW : 1;
    scaleRef.current = effScale;
    radiusRef.current = Math.max(28, localW * 0.34);

    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported
    }
    updateFromPoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateFromPoint(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    resetStick();
  };

  return (
    <div
      ref={baseRef}
      className={`analog-joystick${knob.active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="analog-ring">
        <span className="analog-dot top" />
        <span className="analog-dot right" />
        <span className="analog-dot bottom" />
        <span className="analog-dot left" />
      </div>
      <div
        className="analog-thumb"
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
        }}
      />
    </div>
  );
}
