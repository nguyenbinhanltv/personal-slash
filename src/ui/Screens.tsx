import { useSyncExternalStore } from 'react';
import type { Game } from '../game/Game';
import type { HudStore } from './hudStore';

const CONTROLS: [keys: string[], action: string][] = [
  [['W', 'A', 'S', 'D'], 'Di chuyển'],
  [['J', 'LMB'], 'Chuỗi chém'],
  [['Space', 'Shift'], 'Né (bất tử ngắn)'],
  [['RMB', 'L'], 'Phản đòn · giữ để đỡ'],
  [['1', '2', '3'], 'Đổi mặt nạ'],
  [['Q', 'E'], 'Mặt nạ trước · sau'],
  [['K', 'giữ E'], 'Kỹ năng: Ấn · Khắc · Thủ'],
  [['R'], 'Persona Burst'],
  [['Tab'], 'Khóa mục tiêu'],
  [['P', 'F3'], 'Tạm dừng · hiệu năng'],
];

function exportTelemetry(game: Game): void {
  const source = game.autopilot ? 'browser session, scripted player (autopilot)' : 'browser session';
  const url = URL.createObjectURL(new Blob([game.world.telemetry.toMarkdown(source)], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'combat-telemetry.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // some browsers read the blob after click() returns
}

function Controls() {
  return (
    <ul className="controls">
      {CONTROLS.map(([keys, action]) => (
        <li key={action}>
          <span>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
          {action}
        </li>
      ))}
    </ul>
  );
}

export function Screens({ store, game }: { store: HudStore; game: Game | null }) {
  const s = useSyncExternalStore(store.subscribe, store.get);
  if (s.screen === 'playing') return null;

  if (s.screen === 'error') {
    return (
      <div className="screen" role="alert">
        <h1 className="small">Không thể chạy trò chơi</h1>
        <p className="error-text">{s.error}</p>
        <button type="button" onClick={() => location.reload()}>Tải lại</button>
      </div>
    );
  }
  if (s.screen === 'loading' || !game) {
    return (
      <div className="screen loading">
        <h1 className="small">Đang ghép lại ký ức</h1>
        <progress max={1} value={s.progress} aria-label="Loading" />
      </div>
    );
  }
  if (s.screen === 'title') {
    return (
      <div className="screen title">
        <h1>
          <span>Persona-Slash</span>
          <small>Đấu Trường Ký Ức</small>
        </h1>
        <button type="button" autoFocus onClick={() => game.start(0)}>Vào đấu trường</button>
        <p className="tip">Hạc Giấy đặt Ấn, Katana khắc Ấn, Đại Kiếm kích nổ. Đổi mặt nạ đúng nhịp để nạp Cộng Hưởng; bám một mặt nạ quá lâu sẽ sinh Bất Hòa.</p>
        <Controls />
      </div>
    );
  }
  const t = game.world.telemetry;
  const heading = s.screen === 'paused' ? 'Tạm dừng' : s.screen === 'victory' ? 'Ký ức đã được chuộc lại' : 'Mặt nạ vỡ tan';
  return (
    <div className={`screen ${s.screen}`}>
      <h1 className="small">{heading}</h1>
      <dl className="stats">
        <div><dt>Thời gian</dt><dd>{t.time.toFixed(0)} s</dd></div>
        <div><dt>Sát thương</dt><dd>{Math.round(t.totalDamage).toLocaleString('vi')}</dd></div>
        <div><dt>Đổi đúng nhịp</dt><dd>{t.timelyShifts}/{t.shifts}</dd></div>
        <div><dt>Phản đòn</dt><dd>{t.parries}/{t.parryAttempts}</dd></div>
        <div><dt>Kích nổ Ấn</dt><dd>{t.detonations}</dd></div>
        <div><dt>Persona Burst</dt><dd>{t.bursts}</dd></div>
      </dl>
      <div className="actions">
        {s.screen === 'paused' && <button type="button" autoFocus onClick={() => game.resume()}>Tiếp tục</button>}
        {s.screen === 'defeat' && <button type="button" autoFocus onClick={() => game.retry()}>Thử lại hồi này</button>}
        {s.screen === 'victory' && <button type="button" autoFocus onClick={() => game.start(0)}>Chơi lại</button>}
        {s.screen === 'paused' && <button type="button" className="ghost" onClick={() => game.start(0)}>Chơi lại từ đầu</button>}
        <button type="button" className="ghost" onClick={() => exportTelemetry(game)}>Tải telemetry (.md)</button>
      </div>
      {s.screen === 'paused' && <Controls />}
    </div>
  );
}
