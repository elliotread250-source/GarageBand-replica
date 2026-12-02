import { MAX_PEDALS, PEDALS, TREADLE_PEDALS, effectPresets, processorSpecs } from '@gbr/engine';
import { Knob } from '@gbr/ui-kit';
import { useState } from 'react';
import { t } from '../i18n';
import { endGesture } from '../state/project';
import {
  type BoardPedal, insertPedal, movePedal, parallelSection, pedalDef, readBoard, readMacros, removePedal, replacePedal, writeBoard,
} from './pedalboard-model';
import { applyPreset, setEffectState, setPluginParam } from './plugins';
import styles from './Smart.module.css';

const CATEGORIES = ['Distortion', 'Pitch', 'Modulation', 'Delay & Reverb', 'Filter', 'Dynamics', 'Utility'] as const;
const DRAG = 'application/x-gbr-pedal';

/** Pedalboard window: the board (signal flows left to right), the router, the pedal browser and the macros. */
export function PedalboardEditor({ trackId, index, state }: { trackId: string; index: number; state: Record<string, number> }) {
  const pedals = readBoard(state);
  const macros = readMacros(state);
  const section = parallelSection(pedals);
  const [view, setView] = useState<string>('all');
  const [browser, setBrowser] = useState(true);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const hasRouter = pedals.some((p) => ['Splitter', 'Mixer'].includes(pedalDef(p.type)?.name ?? ''));
  const commit = (next: BoardPedal[], label = t('pedalboard.edit')) => setEffectState(trackId, index, writeBoard(state, next), label);
  const setParam = (id: string, v: number, name: string) => setPluginParam(trackId, index, id, v, name);
  const macroFor = (slot: number, knob: number) => macros.findIndex((m) => m.slot === slot + 1 && m.knob === knob);
  /** A control mapped to a macro shows and sets the macro's value. */
  const knobValue = (p: BoardPedal, j: number) => {
    const m = macroFor(p.slot, j);
    return m >= 0 ? macros[m]!.value : p.knobs[j]!;
  };
  const setKnob = (p: BoardPedal, j: number, v: number) => {
    const m = macroFor(p.slot, j);
    const name = `${pedalDef(p.type)?.name}: ${pedalDef(p.type)?.controls[j]?.name}`;
    if (m >= 0) setParam(`m${m}value`, v, name);
    else setParam(`s${p.slot}k${j}`, v, name);
  };
  const add = (type: number, at = pedals.length) => {
    if (pedals.length >= MAX_PEDALS) return;
    commit(insertPedal(pedals, type, at), t('pedalboard.add', { name: pedalDef(type)?.name ?? '' }));
  };
  const remove = (i: number) => {
    commit(removePedal(pedals, i), t('pedalboard.remove'));
    setSelected(null);
  };
  const drop = (e: React.DragEvent, at: number, onPedal: boolean) => {
    const data = e.dataTransfer.getData(DRAG);
    if (!data) return;
    e.preventDefault();
    e.stopPropagation();
    const [kind, value] = data.split(':');
    const n = Number(value);
    if (kind === 'new') {
      if (onPedal && at < pedals.length) commit(replacePedal(pedals, at, n), t('pedalboard.replace'));
      else add(n, at);
    } else if (kind === 'move' && n !== at) commit(movePedal(pedals, n, at), t('pedalboard.move'));
  };
  const allow = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(DRAG)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
  };

  return (
    <div className={styles.pedalboard} data-testid="pedalboard-editor">
      <div className={styles.ampBar}>
        <select
          defaultValue=""
          onChange={(e) => {
            const p = effectPresets('pedalboard').find((x) => x.name === e.target.value);
            if (p) applyPreset(trackId, index, p.values, p.name);
          }}
          aria-label={t('pedalboard.presets')}
          data-testid="pedalboard-preset"
        >
          <option value="" disabled>{t('pedalboard.presets')}</option>
          {effectPresets('pedalboard').map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        <span className={styles.pbCount}>{t('pedalboard.count', { n: pedals.length, max: MAX_PEDALS })}</span>
        <button className={styles.btn} aria-pressed={macrosOpen} onClick={() => setMacrosOpen(!macrosOpen)} data-testid="pedalboard-macros-toggle">{t('pedalboard.macros')}</button>
      </div>
      <div className={styles.pbMain}>
        <div className={`${styles.pbBoardWrap} ${hasRouter ? styles.pbRouterOn : ''}`}>
          <div className={styles.pbRouter} data-testid="pedalboard-router">
            {(['A', 'B'] as const).map((bus, b) => (
              <div key={bus} className={styles.pbBus}>
                <span className={styles.pbBusName}>{t('pedalboard.bus', { bus })}</span>
                {pedals.map((p, i) => (
                  <span key={i} className={styles.pbBusCell}>
                    {p.bus === b && !['Splitter', 'Mixer'].includes(pedalDef(p.type)?.name ?? '') ? (
                      <button
                        className={styles.pbBusPedal}
                        disabled={!section[i]}
                        title={section[i] ? t('pedalboard.switchBus') : t('pedalboard.busNeedsSplitter')}
                        onClick={() => commit(pedals.map((x, k) => (k === i ? { ...x, bus: x.bus ? 0 : 1 } : x)), t('pedalboard.switchBus'))}
                        data-testid={`pedalboard-bus-${i}`}
                      >
                        {pedalDef(p.type)?.name}
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div
            className={styles.pbBoard}
            onDragOver={allow}
            onDrop={(e) => drop(e, pedals.length, false)}
            data-testid="pedalboard-board"
          >
            {pedals.length === 0 ? <span className={styles.pbEmpty}>{t('pedalboard.empty')}</span> : null}
            {pedals.map((p, i) => {
              const def = pedalDef(p.type)!;
              const treadle = TREADLE_PEDALS.has(def.name);
              return (
                <div
                  key={`${i}:${p.type}`}
                  className={`${styles.pedal} ${selected === i ? styles.pedalSelected : ''} ${p.bus ? styles.pedalBusB : ''}`}
                  style={{ background: def.colour }}
                  draggable
                  tabIndex={0}
                  onClick={() => setSelected(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.stopPropagation();
                      remove(i);
                    }
                  }}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG, `move:${i}`);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={(e) => {
                    // Dragged off the board: removed.
                    if (e.dataTransfer.dropEffect === 'none') remove(i);
                  }}
                  onDragOver={allow}
                  onDrop={(e) => drop(e, i, true)}
                  data-testid={`pedal-${i}`}
                  data-pedal={def.name}
                  aria-label={def.name}
                >
                  <span className={styles.pedalName}>{def.name}</span>
                  <div className={styles.pedalKnobs}>
                    {def.controls.map((c, j) => {
                      const mapped = macroFor(p.slot, j);
                      if (treadle && j === 0) return null;
                      if (c.kind === 'switch' || c.kind === 'enum') {
                        const steps = c.kind === 'switch' ? 2 : Math.round(c.max - c.min) + 1;
                        const step = Math.min(steps - 1, Math.round(knobValue(p, j) * (steps - 1)));
                        const options = c.labels ?? (def.engine ? processorSpecs(def.engine).find((x) => x.id === c.param)?.options : undefined);
                        const label = c.kind === 'enum' ? `${c.name}: ${options?.[Math.round(c.min) + step] ?? step + 1}` : `${c.name} ${step ? '●' : '○'}`;
                        return (
                          <button
                            key={c.name}
                            className={styles.pedalSwitch}
                            onClick={(e) => {
                              e.stopPropagation();
                              setKnob(p, j, steps < 2 ? 0 : ((step + 1) % steps) / (steps - 1));
                            }}
                            title={c.name}
                            data-testid={`pedal-${i}-switch-${j}`}
                          >
                            {label}
                          </button>
                        );
                      }
                      return (
                        <div key={c.name} className={styles.pedalKnob}>
                          <Knob value={knobValue(p, j)} min={0} max={1} defaultValue={c.default ?? 0.5} label={c.name} size={30} format={(x) => `${Math.round(x * 10)}`} onChange={(x) => setKnob(p, j, x)} onCommit={endGesture} testId={`pedal-${i}-knob-${j}`} />
                          <span>{c.name}{mapped >= 0 ? ` (M${mapped + 1})` : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                  {treadle ? (
                    <div
                      className={styles.treadle}
                      onWheel={(e) => setKnob(p, 0, Math.max(0, Math.min(1, knobValue(p, 0) - Math.sign(e.deltaY) * 0.05)))}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        if (!(e.buttons & 1)) return;
                        const r = e.currentTarget.getBoundingClientRect();
                        setKnob(p, 0, Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)));
                      }}
                      onPointerUp={endGesture}
                      title={t('pedalboard.treadle')}
                      data-testid={`pedal-${i}-treadle`}
                    >
                      <div className={styles.treadleFill} style={{ height: `${knobValue(p, 0) * 100}%` }} />
                    </div>
                  ) : null}
                  <button
                    className={styles.footswitch}
                    aria-pressed={p.on}
                    onClick={(e) => {
                      e.stopPropagation();
                      setParam(`s${p.slot}on`, p.on ? 0 : 1, `${def.name}: ${t('pedalboard.footswitch')}`);
                    }}
                    title={t('pedalboard.footswitch')}
                    data-testid={`pedal-${i}-footswitch`}
                  >
                    <span className={styles.led} data-on={p.on} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        {browser ? (
          <div className={styles.pbBrowser} data-testid="pedalboard-browser">
            <select value={view} onChange={(e) => setView(e.target.value)} aria-label={t('pedalboard.view')} data-testid="pedalboard-view">
              <option value="all">{t('pedalboard.showAll')}</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className={styles.pbThumbs}>
              {PEDALS.map((def, n) => (view === 'all' || def.category === view ? (
                <button
                  key={def.name}
                  className={styles.pbThumb}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG, `new:${n + 1}`);
                    e.dataTransfer.effectAllowed = 'copyMove';
                  }}
                  onDoubleClick={() => add(n + 1)}
                  title={t('pedalboard.addHint')}
                  data-testid={`pedal-thumb-${def.name}`}
                >
                  <span className={styles.pbSwatch} style={{ background: def.colour }} />
                  {def.name}
                </button>
              ) : null))}
            </div>
          </div>
        ) : null}
        <button className={styles.pbDisclosure} onClick={() => setBrowser(!browser)} aria-pressed={browser} title={t('pedalboard.browser')} data-testid="pedalboard-browser-toggle">
          {browser ? '▸' : '◂'}
        </button>
      </div>
      {macrosOpen ? (
        <div className={styles.pbMacros} data-testid="pedalboard-macros">
          {macros.map((m, i) => {
            const target = m.slot > 0 ? pedals.find((p) => p.slot === m.slot - 1) : undefined;
            const controls = target ? pedalDef(target.type)!.controls : [];
            return (
              <div key={i} className={styles.pbMacro}>
                <span>{t('pedalboard.macro', { n: i + 1 })}</span>
                <select value={m.slot} onChange={(e) => setParam(`m${i}slot`, Number(e.target.value), t('pedalboard.macro', { n: i + 1 }))} aria-label={t('pedalboard.macroPedal', { n: i + 1 })} data-testid={`macro-${i}-pedal`}>
                  <option value={0}>{t('pedalboard.none')}</option>
                  {pedals.map((p, k) => (pedalDef(p.type)!.controls.length > 0 && !['Splitter', 'Mixer'].includes(pedalDef(p.type)!.name) ? <option key={k} value={p.slot + 1}>{`${k + 1}. ${pedalDef(p.type)!.name}`}</option> : null))}
                </select>
                <select value={m.knob} disabled={!target} onChange={(e) => setParam(`m${i}knob`, Number(e.target.value), t('pedalboard.macro', { n: i + 1 }))} aria-label={t('pedalboard.macroControl', { n: i + 1 })} data-testid={`macro-${i}-control`}>
                  {controls.map((c, j) => <option key={c.name} value={j}>{c.name}</option>)}
                </select>
                <label className={styles.ampOutput}>
                  {t('pedalboard.cc')}
                  <input type="number" min={0} max={127} value={m.cc} onChange={(e) => setParam(`m${i}cc`, Math.max(0, Math.min(127, Number(e.target.value) || 0)), t('pedalboard.macro', { n: i + 1 }))} title={t('pedalboard.ccHint')} data-testid={`macro-${i}-cc`} />
                </label>
                <input type="range" min={0} max={1} step={0.01} value={m.value} onChange={(e) => setParam(`m${i}value`, Number(e.target.value), t('pedalboard.macro', { n: i + 1 }))} onPointerUp={endGesture} aria-label={t('pedalboard.macroValue', { n: i + 1 })} />
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
