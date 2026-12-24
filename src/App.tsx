import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import { Hud } from './ui/Hud';
import { HudStore } from './ui/hudStore';
import { Screens } from './ui/Screens';

/** Mounts the game once and hands React a throttled store; the loop never re-renders this component. */
export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [store] = useState(() => new HudStore());
  const [game, setGame] = useState<Game | null>(null);

  useEffect(() => {
    const g = new Game(host.current!, store);
    g.init().catch((err: unknown) => g.fail(err));
    setGame(g);
    return () => {
      g.dispose();
      setGame(null);
    };
  }, [store]);

  return (
    <main className="app">
      <div ref={host} className="viewport" />
      <Hud store={store} />
      <Screens store={store} game={game} />
    </main>
  );
}
