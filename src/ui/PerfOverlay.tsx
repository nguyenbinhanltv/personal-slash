import type { PerfSample } from './hudStore';

export function PerfOverlay({ perf }: { perf: PerfSample }) {
  const rows: [string, string][] = [
    ['FPS', `${perf.fps.toFixed(0)} (${perf.frameMs.toFixed(1)} ms)`],
    ['Draw calls', String(perf.drawCalls)],
    ['Triangles', `${(perf.triangles / 1000).toFixed(0)}k`],
    ['Geometries', String(perf.geometries)],
    ['Textures', String(perf.textures)],
    ['Programs', String(perf.programs)],
    ['Tracked GPU assets', String(perf.tracked)],
    ['Pixel ratio', perf.dpr.toFixed(2)],
  ];
  return (
    <dl className="perf" aria-label="Performance">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
