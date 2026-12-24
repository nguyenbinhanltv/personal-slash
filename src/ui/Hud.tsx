import { useSyncExternalStore, type CSSProperties } from 'react';
import { MASKS } from '../game/combat/masks';
import type { HudSnapshot, HudStore } from './hudStore';
import { MaskGlyph } from './MaskGlyph';
import { MaskSlots } from './MaskSlots';
import { PerfOverlay } from './PerfOverlay';

const pct = (v: number): CSSProperties => ({ '--v': Math.max(0, Math.min(1, v)) }) as CSSProperties;

function Meter({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <div className={`meter ${className}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} style={pct(value)}>
      <i className="lag" />
      <i className="fill" />
    </div>
  );
}

function EnemyPlate({ enemy, foes, locked }: { enemy: NonNullable<HudSnapshot['enemy']>; foes: number; locked: boolean }) {
  return (
    <section className={`enemy-plate${enemy.broken ? ' broken' : ''}`} aria-label={enemy.title}>
      <header>
        <strong>{enemy.name}</strong>
        <span>{enemy.title}</span>
        {locked && <em className="tag">Khóa</em>}
        {foes > 1 && <em className="tag">×{foes}</em>}
        {enemy.mark > 0 && <em className={`mark stage-${enemy.mark}`}>{enemy.mark === 1 ? 'Ấn · đổi Katana' : 'Khắc · đổi Đại Kiếm'}</em>}
      </header>
      <Meter label="Enemy HP" value={enemy.hp} className="enemy-hp" />
      <div className="guard-row">
        <Meter label="Enemy Guard" value={enemy.broken ? enemy.breakLeft : enemy.guard} className="guard" />
        <b>{enemy.broken ? 'PHÁ THẾ' : 'THẾ THỦ'}</b>
      </div>
      {enemy.phases > 1 && (
        <div className="pips" aria-label={`Phase ${enemy.phase} of ${enemy.phases}`}>
          {Array.from({ length: enemy.phases }, (_, i) => <i key={i} className={i < enemy.phase ? 'on' : ''} />)}
        </div>
      )}
    </section>
  );
}

function Cutin({ mask }: { mask: 0 | 1 | 2 }) {
  const def = MASKS[mask];
  return (
    <div className="cutin" data-mask={mask}>
      <div className="cutin-lines" />
      <div className="cutin-top" />
      <div className="cutin-band">
        <MaskGlyph mask={mask} />
        <div>
          <small>{def.name}</small>
          <strong>{def.burstName}</strong>
        </div>
      </div>
    </div>
  );
}

export function Hud({ store }: { store: HudStore }) {
  const s = useSyncExternalStore(store.subscribe, store.get);
  const live = s.screen === 'playing' || s.screen === 'paused';
  return (
    <div className={`hud${live ? '' : ' hidden'}${s.cutin ? ' in-cutin' : ''}${s.fractured ? ' fractured' : ''}`} data-mask={s.mask}>
      {s.enemy && <EnemyPlate enemy={s.enemy} foes={s.foes} locked={s.locked} />}

      <section className="vitals" aria-label="Player">
        <div className="hp-label">
          <b>HP</b>
          <span>{Math.round(s.hp * 1000)}</span>
        </div>
        <Meter label="HP" value={s.hp} className={`hp${s.hp < 0.3 ? ' low' : ''}`} />
        <div className="dissonance-row">
          <Meter label="Dissonance" value={s.dissonance / 100} className={`dissonance${s.dissonance > 60 ? ' high' : ''}`} />
          <b>{s.fractured ? 'RẠN VỠ' : 'BẤT HÒA'}</b>
        </div>
      </section>

      <section className="persona" aria-label="Persona">
        <MaskSlots active={s.mask} slots={s.slots} mark={s.enemy?.mark ?? 0} />
        <div className={`resonance-row${s.burstReady ? ' ready' : ''}`}>
          <b>{s.burstReady ? 'BỘC PHÁT' : 'CỘNG HƯỞNG'}</b>
          <Meter label="Resonance" value={s.resonance / 100} className="resonance" />
          <kbd>R</kbd>
        </div>
      </section>

      {s.callout && <div key={s.callout.key} className={`callout ${s.callout.tone}`} role="status">{s.callout.text}</div>}
      {s.banner && (
        <div key={s.banner.key} className={`banner${s.banner.slim ? ' slim' : ''}`} role="status">
          <strong>{s.banner.title}</strong>
          <span>{s.banner.subtitle}</span>
        </div>
      )}
      {s.cutin && <Cutin key={s.cutin.key} mask={s.cutin.mask} />}
      {s.perf && <PerfOverlay perf={s.perf} />}
    </div>
  );
}
