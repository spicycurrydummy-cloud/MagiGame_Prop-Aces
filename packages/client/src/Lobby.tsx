// ロビー。左に参加者のボードと遊び方、右に格納庫（機種と部品）。1 画面におさめて、下にスクロールしなくてよいようにする。
import { useEffect, useRef, useState } from 'react';
import { packRgba } from 'ply2d';
import {
  AIRFRAMES, BOMBS, COLOR_COUNT, MAX_PLAYERS, SKILL_LABELS, SLOTS, SPECIALS, STALL_SPEED, cleanLoadout, statsOf,
  type Loadout, type PlaneStats, type PlayerView, type RoomView,
} from '@prop-aces/shared';
import { HowTo } from './App.tsx';
import type { Conn } from './net.ts';
import { PLANE_COLORS, TEAM_COLORS, css, planeModels } from './stack/models.ts';
import { createStackView } from './stack/view.ts';

const LOADOUT_KEY = 'prop-aces-loadout';
const TEAM_NAMES = ['赤チーム', '青チーム'];
const MODES = [
  { key: 'team', name: 'チーム戦', time: '5 分', text: '赤と青に分かれて、相手を落とし、相手の基地の的をこわす。点の高いチームの勝ち。相手の司令部をこわしたら、その場で勝ち。' },
  { key: 'ffa', name: '個人戦', time: '5 分', text: 'みんな敵。相手を落とし、地図にちらばる的をこわす。点の高い人の勝ち。' },
  {
    key: 'siege',
    name: '首都陥落戦',
    time: '10 分',
    text: '相手の首都を爆撃でこわしたら勝ち。まず小島や相手の前線基地の空を取る（相手のいない空を飛びつづける）。前線基地を取るまで、首都に爆弾はほとんどきかない。取った場所からは出撃でき、そこのしせつも自分たちのものになる。',
  },
] as const;

/** その人の装備を、ひとことで */
function gearLine(l: Loadout): string {
  const parts: string[] = [AIRFRAMES[l.frame]!.name];
  if (l.special > 0) parts.push(SPECIALS[l.special]!.name);
  if (l.bomb > 0) parts.push(BOMBS[l.bomb]!.name);
  return parts.join('・');
}

export function Lobby({ view, conn, onLeave }: { view: RoomView; conn: Conn; onLeave: () => void }) {
  const host = view.you === view.hostId;
  const me = view.players.find((p) => p.id === view.you)!;
  const s = view.settings;
  const teamed = s.mode !== 'ffa';
  const maxCpu = MAX_PLAYERS - view.players.length;
  const mode = MODES.find((m) => m.key === s.mode)!;
  const [help, setHelp] = useState(false);

  // 前にえらんだ機体の形を、おぼえていれば最初に送る
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOADOUT_KEY) ?? 'null') as unknown;
      if (saved) conn.send({ t: 'me', loadout: cleanLoadout(saved) });
    } catch {
      // おぼえていなければ、はじめの形のまま
    }
  }, [conn]);
  const setLoadout = (l: Loadout) => {
    localStorage.setItem(LOADOUT_KEY, JSON.stringify(l));
    conn.send({ t: 'me', loadout: l });
  };

  // CPU は、始まるときに少ないほうのチームから入る。ボードには、その見こみを出す
  const cpuTeams = [0, 0];
  const count = [view.players.filter((p) => p.team === 0).length, view.players.filter((p) => p.team === 1).length];
  for (let i = 0; i < s.cpus; i++) {
    const t = count[0]! <= count[1]! ? 0 : 1;
    count[t]!++;
    cpuTeams[t]!++;
  }

  const pilot = (p: PlayerView) => (
    <li key={p.id} className={`${p.connected ? '' : 'away'} ${p.id === view.you ? 'you' : ''}`}>
      <span className="swatch" style={{ background: css(PLANE_COLORS[p.color]!) }} />
      <span className="pname">
        {p.name}
        {p.id === view.hostId && <span className="tag">部屋主</span>}
        {!p.connected && <span className="tag">席を外しています</span>}
      </span>
      <span className="gear">{gearLine(p.loadout)}</span>
    </li>
  );
  const cpuRow = (n: number) =>
    n > 0 && (
      <li className="cpu">
        <span className="swatch" />
        <span className="pname">れんしゅう機 × {n}</span>
        <span className="gear">CPU（{SKILL_LABELS[s.skill]}）</span>
      </li>
    );

  return (
    <main className="lobby">
      <header className="lobby-top">
        <h1>プロペラエース</h1>
        <div className="roomcode">
          部屋コード <b>{view.code}</b>
        </div>
        <span className="grow" />
        <button onClick={() => setHelp(true)}>うごかし方</button>
        <button onClick={onLeave}>部屋を出る</button>
      </header>

      <div className="lobby-body">
        <section className="card board">
          <h2>
            出撃するパイロット <span className="muted">{view.players.length + s.cpus} 機</span>
          </h2>
          {teamed ? (
            <div className="teams">
              {[0, 1].map((t) => (
                <div key={t} className="team" style={{ borderColor: css(TEAM_COLORS[t]!) }}>
                  <div className="team-head" style={{ background: css(TEAM_COLORS[t]!) }}>
                    {s.mode === 'siege' ? (t === 0 ? '赤の国' : '青の国') : TEAM_NAMES[t]}
                    {me.team !== t && <button onClick={() => conn.send({ t: 'me', team: t })}>こちらに入る</button>}
                  </div>
                  <ul className="players">
                    {view.players.filter((p) => p.team === t).map(pilot)}
                    {cpuRow(cpuTeams[t]!)}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <ul className="players">
              {view.players.map(pilot)}
              {cpuRow(s.cpus)}
            </ul>
          )}

          <h2>遊び方{!host && <span className="muted">　部屋主が決めます</span>}</h2>
          <div className="row tight">
            {MODES.map((m) => (
              <button key={m.key} className={s.mode === m.key ? 'on' : ''} disabled={!host} onClick={() => conn.send({ t: 'set', mode: m.key })}>
                {m.name}
              </button>
            ))}
          </div>
          <p className="mode-text">
            <b>{mode.time}</b>　{mode.text}
          </p>
          <div className="row tight">
            <span className="slot">CPU</span>
            <button disabled={!host || s.cpus <= 0} onClick={() => conn.send({ t: 'set', cpus: s.cpus - 1 })}>
              −
            </button>
            <b className="num">{s.cpus} 機</b>
            <button disabled={!host || s.cpus >= maxCpu} onClick={() => conn.send({ t: 'set', cpus: s.cpus + 1 })}>
              ＋
            </button>
            {SKILL_LABELS.map((l, i) => (
              <button key={l} className={s.skill === i ? 'on' : ''} disabled={!host} onClick={() => conn.send({ t: 'set', skill: i })}>
                {l}
              </button>
            ))}
          </div>
          <span className="grow" />
          {host ? (
            <button className="primary big" onClick={() => conn.send({ t: 'start' })}>
              出撃する
            </button>
          ) : (
            <p className="muted wait">部屋主が始めるのを待っています…</p>
          )}
        </section>

        <Hangar
          loadout={me.loadout}
          onChange={setLoadout}
          team={teamed ? me.team : -1}
          color={me.color}
          colors={
            <div className="colors">
              {Array.from({ length: COLOR_COUNT }, (_, c) => (
                <button
                  key={c}
                  className={`color ${me.color === c ? 'on' : ''}`}
                  style={{ background: css(PLANE_COLORS[c]!) }}
                  disabled={view.players.some((p) => p.id !== view.you && p.color === c)}
                  aria-label={`色 ${c + 1}`}
                  onClick={() => conn.send({ t: 'me', color: c })}
                />
              ))}
            </div>
          }
        />
      </div>

      {help && (
        <div className="modal" onClick={() => setHelp(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <HowTo />
            <button className="primary" onClick={() => setHelp(false)}>
              とじる
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

/** えらんだ機体を、くるくる回して見せる */
function PlanePreview({ team, color, frame }: { team: number; color: number; frame: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const view = createStackView(canvas, { scale: 4, background: packRgba(150, 205, 240) });
    view.resize(canvas.clientWidth, canvas.clientHeight);
    const models = planeModels(team, color, frame);
    const e = view.add('plane', models.frames[0]);
    view.scene.camera.snap(0, -6);
    let raf = 0;
    let n = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      n++;
      e.volume = models.frames[(n >> 1) & 1];
      e.z = 9 + Math.sin(now / 500) * 1.2;
      e.yaw = now / 1400;
      e.roll = Math.sin(now / 900) * 0.25;
      view.render();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [team, color, frame]);
  return <canvas ref={ref} className="preview" />;
}

const STAT_ROWS: { label: string; of: (s: PlaneStats) => number; min: number; max: number; show: (s: PlaneStats) => string }[] = [
  { label: '速さ', of: (s) => s.cruise, min: 80, max: 110, show: (s) => String(s.cruise) },
  { label: '加速', of: (s) => s.maxSpeed, min: 120, max: 175, show: (s) => String(s.maxSpeed) },
  { label: '小回り', of: (s) => s.turn, min: 0.55, max: 1.3, show: (s) => `${Math.round(s.turn * 100)}%` },
  { label: '上がりやすさ', of: (s) => -s.layerLoss, min: -36, max: -18, show: (s) => `−${s.layerLoss.toFixed(0)}` },
  { label: '体力', of: (s) => s.hp, min: 0, max: 200, show: (s) => String(s.hp) },
  { label: 'ブースト', of: (s) => s.boostSeconds, min: 0, max: 8, show: (s) => `${s.boostSeconds} 秒` },
];

/** 格納庫: 機種と部品をえらぶ。強い部品は重く、重さがそのまま弱点になる */
function Hangar({ loadout, onChange, team, color, colors }: { loadout: Loadout; onChange: (l: Loadout) => void; team: number; color: number; colors: React.ReactNode }) {
  // マウスをのせた部品に変えたら、どうなるか（棒に、ちがいを重ねて出す）
  const [hover, setHover] = useState<{ loadout: Loadout; name: string; note: string } | null>(null);
  const st = statsOf(loadout);
  const next = hover ? statsOf(hover.loadout) : null;
  const fits = (l: Loadout) => {
    const x = statsOf(l);
    return x.weight <= x.maxWeight;
  };
  const frame = AIRFRAMES[loadout.frame]!;
  const stallRisk = st.cruise - st.layerLoss < STALL_SPEED;

  return (
    <section className="card hangar">
      <div className="hangar-top">
        <div className="preview-box">
          <PlanePreview team={team} color={color} frame={hover ? hover.loadout.frame : loadout.frame} />
          {colors}
        </div>
        <div className="frames">
          <h2>格納庫</h2>
          <div className="frame-cards">
            {AIRFRAMES.map((f, i) => {
              // 機種を変えて重すぎになるときは、部品をはじめの形にもどす
              const l = cleanLoadout({ ...loadout, frame: i });
              return (
                <button
                  key={f.name}
                  className={`frame-card ${loadout.frame === i ? 'on' : ''}`}
                  onClick={() => onChange(l)}
                  onMouseEnter={() => setHover({ loadout: l, name: f.name, note: f.note })}
                  onMouseLeave={() => setHover(null)}
                >
                  <b>{f.name}</b>
                  <small>
                    体力 {f.hp}・爆弾 {f.bombs}・重さ {f.maxWeight} まで
                  </small>
                </button>
              );
            })}
          </div>
          <div className="stats">
            {STAT_ROWS.map((r) => {
              const pct = (s: PlaneStats) => Math.max(3, Math.min(100, ((r.of(s) - r.min) / (r.max - r.min)) * 100));
              const d = next ? r.of(next) - r.of(st) : 0;
              return (
                <div key={r.label}>
                  <span>{r.label}</span>
                  <i>
                    <b style={{ width: `${pct(st)}%` }} />
                    {next && Math.abs(d) > 1e-9 && <u className={d > 0 ? 'up' : 'down'} style={{ left: `${Math.min(pct(st), pct(next))}%`, width: `${Math.abs(pct(next) - pct(st))}%` }} />}
                  </i>
                  <em className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{next && d !== 0 ? r.show(next) : r.show(st)}</em>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="slots">
        {SLOTS.map((slot) => (
          <div className="slot-row" key={slot.key}>
            <span className="slot">{slot.label}</span>
            {slot.options.map((o, i) => {
              const l = { ...loadout, [slot.key]: i };
              const ok = fits(l);
              return (
                <button
                  key={o.name}
                  className={`${loadout[slot.key] === i ? 'on' : ''} ${ok ? '' : 'heavy'}`}
                  aria-disabled={!ok}
                  onClick={() => ok && onChange(l)}
                  onMouseEnter={() => setHover({ loadout: l, name: o.name, note: ok ? o.note || 'はじめの形' : `${o.note}（重すぎて積めない）` })}
                  onMouseLeave={() => setHover(null)}
                >
                  {o.name}
                  {o.weight !== 0 && <small>{o.weight > 0 ? `+${o.weight}` : o.weight}</small>}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="hangar-foot">
        <div className="weight">
          <span className="slot">重さ</span>
          {Array.from({ length: frame.maxWeight }, (_, i) => (
            <i key={i} className={i < st.weight ? 'full' : next && i < next.weight ? 'ghost' : ''} />
          ))}
          <b>
            {st.weight} / {st.maxWeight}
          </b>
        </div>
        <p className="note">
          {hover ? (
            <>
              <b>{hover.name}</b>　{hover.note}
            </>
          ) : (
            <>
              ミサイル {st.missiles}　{BOMBS[st.bombType]!.name} {st.bombs}　機銃 {st.gunDamage} × 毎秒 {st.gunRate}
              {st.special > 0 && `　特殊装備: ${SPECIALS[st.special]!.name}`}
              {stallRisk && <span className="warn">　※ 重いので、加速しないで 1 だん上げると失速する</span>}
            </>
          )}
        </p>
      </div>
    </section>
  );
}
