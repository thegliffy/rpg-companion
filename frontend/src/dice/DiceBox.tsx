import { Fragment, useEffect, useRef, useState } from "react";
import {
  createDiceThrow,
  dieCssTransform,
  faceLayout,
  getDieMesh,
  qrot,
  stepDiceThrow,
  vdot,
  type ThrowDieSpec,
  type ThrowState,
} from "shared";

const LIGHT = { x: 0.22, y: -0.42, z: 0.88 };
const LIGHT_LEN = Math.hypot(LIGHT.x, LIGHT.y, LIGHT.z);

type Tag = { value: number; kept: boolean; sides: number };

/**
 * Throws polyhedral dice in a box. Collision is simulated here; the face that
 * lands up is the value already on `dice` (the server result).
 */
export function DiceBox({
  dice,
  reduced,
  onSettled,
}: {
  dice: ThrowDieSpec[];
  reduced: boolean;
  onSettled: () => void;
}) {
  const worldRef = useRef<HTMLDivElement>(null);
  const roots = useRef<(HTMLDivElement | null)[]>([]);
  const shadows = useRef<(HTMLDivElement | null)[]>([]);
  const faces = useRef<(HTMLElement | null)[][]>([]);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const diceRef = useRef(dice);
  diceRef.current = dice;
  const signature = `${reduced ? "still" : "throw"}:${dice.map((d) => `${d.sides}.${d.value}.${d.kept ? 1 : 0}`).join(",")}`;
  const [tags, setTags] = useState<Tag[] | null>(reduced ? dice.map((d) => ({ ...d })) : null);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const specs = diceRef.current;
    const state: ThrowState = createDiceThrow(specs, {
      width: world.clientWidth,
      depth: world.clientHeight,
      settled: reduced,
    });

    specs.forEach((spec, i) => {
      const mesh = getDieMesh(spec.sides);
      const radius = state.dice[i].radius;
      mesh.faces.forEach((face, fi) => {
        const el = faces.current[i]?.[fi];
        if (!el) return;
        const layout = faceLayout(face, radius);
        el.style.width = `${layout.width}px`;
        el.style.height = `${layout.height}px`;
        el.style.marginLeft = `${-layout.width / 2}px`;
        el.style.marginTop = `${-layout.height / 2}px`;
        el.style.transform = layout.transform;
        el.style.clipPath = layout.clipPath;
        el.style.fontSize = `${layout.fontSize}px`;
      });
    });

    const paint = (s: ThrowState) => {
      s.dice.forEach((body, i) => {
        const root = roots.current[i];
        if (root) {
          root.style.transform = dieCssTransform(body.x, body.y, body.z, body.q);
          root.classList.toggle("is-drop", s.settled && !body.kept);
          root.classList.toggle("is-crit", s.settled && body.kept && body.sides === 20 && body.value === 20);
          root.classList.toggle("is-fumble", s.settled && body.kept && body.sides === 20 && body.value === 1);
        }
        const shadow = shadows.current[i];
        if (shadow) {
          const lift = Math.max(0, body.z - body.radius);
          const scale = Math.max(0.35, 1 - lift / 160);
          shadow.style.transform = `translate3d(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px, 1px) scale(${scale.toFixed(3)})`;
          shadow.style.opacity = String(Math.max(0.12, 0.5 * scale));
        }
        const mesh = getDieMesh(body.sides);
        mesh.faces.forEach((face, fi) => {
          const el = faces.current[i]?.[fi];
          if (!el) return;
          const n = qrot(body.q, face.normal);
          const nd = Math.max(0, vdot(n, LIGHT) / LIGHT_LEN);
          const dim = s.settled && !body.kept ? 0.62 : 1;
          el.style.filter = `brightness(${((0.5 + 0.9 * nd) * dim).toFixed(3)})`;
        });
      });
    };

    const finish = (s: ThrowState) => {
      const ordered = s.dice.slice().sort((a, b) => a.x - b.x);
      setTags(ordered.map((d) => ({ value: d.value, kept: d.kept, sides: d.sides })));
      onSettledRef.current();
    };

    paint(state);
    if (state.settled) {
      finish(state);
      return;
    }

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      // Catch up the whole gap. Capping a frame at 34ms made a 4fps recording
      // take twenty seconds of wall time to finish a two-second throw.
      let pending = Math.min(0.2, Math.max(0, (now - last) / 1000));
      last = now;
      while (pending > 0.0001 && !state.settled) {
        const dt = Math.min(1 / 60, pending);
        stepDiceThrow(state, dt);
        pending -= dt;
      }
      paint(state);
      if (state.settled) finish(state);
      else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // signature changes when the stored faces change (a reroll). The array identity does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, reduced]);

  const showTags = tags?.some((t) => !t.kept) ?? false;

  return (
    <div className="dice-physical">
      <div className="dice-stage" aria-hidden="true">
        <div className="dice-world" ref={worldRef}>
          <div className="dice-floor" />
          <div className="dice-wall dice-wall--n" />
          <div className="dice-wall dice-wall--s" />
          <div className="dice-wall dice-wall--w" />
          <div className="dice-wall dice-wall--e" />
          {dice.map((die, i) => {
            const mesh = getDieMesh(die.sides);
            return (
              <Fragment key={`${die.sides}-${i}`}>
                <div className="die-shadow" ref={(el) => { shadows.current[i] = el; }} />
                <div className="die3d" ref={(el) => { roots.current[i] = el; }}>
                  {mesh.faces.map((face, fi) => (
                    <div
                      key={face.value}
                      className="die-face"
                      ref={(el) => {
                        if (!faces.current[i]) faces.current[i] = [];
                        faces.current[i][fi] = el;
                      }}
                    >
                      {face.value}
                    </div>
                  ))}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
      {showTags && tags && (
        <div className="contest-pair">
          {tags.map((tag, i) => (
            <div key={i} className={tag.kept ? "contest-die contest-die--counts" : "contest-die contest-die--dropped"}>
              <span className="contest-die__tag">{tag.kept ? "Counts" : "Dropped"}</span>
              <b className="contest-die__value">{tag.value}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
