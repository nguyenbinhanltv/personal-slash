import type { CSSProperties } from 'react';
import { MASKS } from '../game/combat/masks';
import type { MarkStage, MaskId } from '../game/combat/types';
import type { HudSnapshot } from './hudStore';
import { MaskGlyph } from './MaskGlyph';

/** The mask the Mark chain wants next: 1 = marked -> katana, 2 = primed -> greatsword. */
const NEXT_FOR_MARK: Record<MarkStage, MaskId | null> = { 0: null, 1: 1, 2: 2 };

export function MaskSlots({ active, slots, mark }: { active: MaskId; slots: HudSnapshot['slots']; mark: MarkStage }) {
  return (
    <ol className="slots">
      {MASKS.map((m) => {
        const slot = slots[m.id]!;
        const isActive = m.id === active;
        const wanted = NEXT_FOR_MARK[mark] === m.id && !isActive;
        return (
          <li
            key={m.key}
            data-mask={m.id}
            className={`slot${isActive ? ' active' : ''}${wanted ? ' wanted' : ''}${!isActive && slot.shift > 0 ? ' cooling' : ''}`}
            style={{ '--shift': slot.shift, '--skill': slot.skill } as CSSProperties}
            aria-current={isActive}
          >
            <kbd>{m.id + 1}</kbd>
            <MaskGlyph mask={m.id} />
            <span className="slot-name">{m.name}</span>
            <span className="slot-skill">
              <i />
              {isActive ? `K · ${m.skillName}` : m.weapon}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
