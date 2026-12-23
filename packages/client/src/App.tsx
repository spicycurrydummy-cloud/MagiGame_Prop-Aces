import { useEffect, useRef, useState } from 'react';
import type { GameStatic, JoinResult, Records, ResultView, RoomView } from '@prop-aces/shared';
import { api } from './api.ts';
import { Game } from './game/Game.tsx';
import { Lobby } from './Lobby.tsx';
import { connect, type Conn } from './net.ts';
import { PLANE_COLORS, TEAM_COLORS, css } from './stack/models.ts';

const SESSION_KEY = 'prop-aces-session';
const NAME_KEY = 'prop-aces-name';
const TEAM_NAMES = ['赤チーム', '青チーム'];

function loadSession(): JoinResult | null {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as JoinResult | null;
  } catch {
    return null;
  }
}

export function App() {
  const [session, setSession] = useState<JoinResult | null>(loadSession);
  const [notice, setNotice] = useState('');
  const enter = (s: JoinResult) => {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    setNotice('');
    setSession(s);
  };
  const leave = (reason = '') => {
    sessionStorage.removeItem(SESSION_KEY);
    setNotice(reason);
    setSession(null);
  };
  return session ? <RoomScreen key={session.playerId} session={session} onLeave={leave} /> : <Home onEnter={enter} notice={notice} />;
}

function Home({ onEnter, notice }: { onEnter: (s: JoinResult) => void; notice: string }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [records, setRecords] = useState<Records | null>(null);

  useEffect(() => {
    // ゲームラボで入っている人は、その名前を最初から入れておく
    void api.portalMe().then((me) => me.name && setName((n) => n || me.name!)).catch(() => {});
    void api.records().then(setRecords).catch(() => {});
  }, []);

  const go = async (join: boolean) => {
    setBusy(true);
    setError('');
    try {
      localStorage.setItem(NAME_KEY, name);
      onEnter(join ? await api.joinRoom(code, name) : await api.createRoom(name));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="home">
      <h1>プロペラエース</h1>
      <p className="lead">上層・中層・下層、3 つの高さの空で撃ち合う、プロペラ戦闘機の空中戦。1〜8 人、1 回 5 分。</p>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <label>
          なまえ
          <input value={name} maxLength={12} onChange={(e) => setName(e.target.value)} placeholder="パイロットの名前" />
        </label>
        <div className="row">
          <button className="primary" disabled={busy || !name.trim()} onClick={() => void go(false)}>
            部屋を作る
          </button>
          <span className="muted">または</span>
          <input className="code" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="コード" />
          <button disabled={busy || !name.trim() || code.length < 4} onClick={() => void go(true)}>
            入る
          </button>
        </div>
      </section>
      <HowTo />
      {records && (records.me || records.top.length > 0) && (
        <section className="card">
          <h2>戦績</h2>
          {records.me && (
            <p>
              あなた: {records.me.games} 戦 {records.me.wins} 勝　撃墜 {records.me.kills}　地上の的 {records.me.ground}　いちばんの点 {records.me.best}
            </p>
          )}
          {records.top.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>なまえ</th>
                  <th>撃墜</th>
                  <th>地上の的</th>
                  <th>勝ち / 出撃</th>
                  <th>いちばんの点</th>
                </tr>
              </thead>
              <tbody>
                {records.top.map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.kills}</td>
                    <td>{r.ground}</td>
                    <td>
                      {r.wins} / {r.games}
                    </td>
                    <td>{r.best}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}

export function HowTo() {
  return (
    <section className="card howto">
      <h2>うごかし方</h2>
      <table>
        <tbody>
          <tr>
            <th>左右に曲がる</th>
            <td>
              <kbd>A</kbd> <kbd>D</kbd>（<kbd>←</kbd> <kbd>→</kbd>）
            </td>
          </tr>
          <tr>
            <th>高さを 1 だん上げる / 下げる</th>
            <td>
              <kbd>W</kbd> <kbd>S</kbd>（<kbd>↑</kbd> <kbd>↓</kbd>）　上げるとおそく、下げると速くなる
            </td>
          </tr>
          <tr>
            <th>加速 / 減速</th>
            <td>
              <kbd>Shift</kbd>（<kbd>E</kbd>） / <kbd>Q</kbd>（<kbd>Z</kbd>）　ブースト燃料を使う
            </td>
          </tr>
          <tr>
            <th>機銃 / ミサイル / 爆弾</th>
            <td>
              <kbd>Space</kbd> / <kbd>J</kbd>（<kbd>F</kbd>） / <kbd>K</kbd>（<kbd>G</kbd>）
            </td>
          </tr>
          <tr>
            <th>特殊装備</th>
            <td>
              <kbd>L</kbd>（<kbd>H</kbd>）　ロビーでえらんだもの（ステルス・ナイトロ・フレア・消火器）
            </td>
          </tr>
          <tr>
            <th>きりもみ回避</th>
            <td>左か右をすばやく 2 回。0.8 秒のあいだ無敵（白く点滅）</td>
          </tr>
          <tr>
            <th>インメルマンターン</th>
            <td>上をすばやく 2 回。1 だん上がりながら反転（おそくなる）</td>
          </tr>
          <tr>
            <th>スプリット S</th>
            <td>下をすばやく 2 回。1 だん下がりながら反転（速くなる）</td>
          </tr>
          <tr>
            <th>宙返り</th>
            <td>下 → 上（または上 → 下）とすばやく。その場でぐるっと回って、後ろの相手を前に行かせる</td>
          </tr>
        </tbody>
      </table>
      <ul>
        <li>機銃は、同じ高さの相手にだけ当たる。ミサイルは、ちがう高さの相手も追いかける</li>
        <li>おそくなりすぎると失速して、2 秒フラフラしながら 1 だん落ちる</li>
        <li>地上の的は、爆弾か、下層からの機銃でこわせる。対空砲は上層にはとどかない</li>
        <li>空にうかぶ燃料かんを取ると、ブースト燃料が 25% もどる</li>
      </ul>
    </section>
  );
}

function RoomScreen({ session, onLeave }: { session: JoinResult; onLeave: (reason?: string) => void }) {
  const [view, setView] = useState<RoomView | null>(null);
  const [online, setOnline] = useState(true);
  const [startAt, setStartAt] = useState(0);
  const connRef = useRef<Conn | null>(null);
  const [conn, setConn] = useState<Conn | null>(null);
  const phaseRef = useRef('');
  const [game, setGame] = useState<GameStatic | null>(null);

  useEffect(() => {
    const c = connect(session, {
      room: (v) => {
        // 対戦が始まったときに、出撃までの秒読みの終わりを決める
        // （対戦のあいだ変わらないものも、ここで 1 回だけ受けとる。部屋の知らせが来るたびに画面を作りなおさないように）
        if (v.phase === 'playing' && phaseRef.current !== 'playing') {
          setStartAt(Date.now() + v.countdown * 1000);
          setGame(v.game);
        }
        phaseRef.current = v.phase;
        setView(v);
      },
      closed: (reason) => onLeave(reason),
      online: setOnline,
    });
    connRef.current = c;
    setConn(c);
    return () => c.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);


  if (!view || !conn) return <main className="home">部屋につないでいます…</main>;
  const leave = () => {
    conn.send({ t: 'leave' });
    onLeave();
  };
  return (
    <>
      {!online && <div className="offline">サーバにつなぎなおしています…</div>}
      {view.phase === 'playing' && game && <Game game={game} conn={conn} startAt={startAt} />}
      {view.phase === 'lobby' && <Lobby view={view} conn={conn} onLeave={leave} />}
      {view.phase === 'result' && view.result && <Result view={view} result={view.result} conn={conn} onLeave={leave} />}
    </>
  );
}

function Result({ view, result, conn, onLeave }: { view: RoomView; result: ResultView; conn: Conn; onLeave: () => void }) {
  const host = view.you === view.hostId;
  const mine = view.game ? result.rows.find((r) => r.plane === view.game!.you) : undefined;
  const team = result.mode !== 'ffa';
  let headline: string;
  if (result.winner < 0) headline = '引き分け';
  else if (team) headline = `${TEAM_NAMES[result.winner]}の勝ち！${result.hqDown ? (result.mode === 'siege' ? '（首都陥落！）' : '（司令部をこわした）') : ''}`;
  else headline = `${result.rows.find((r) => r.plane === result.winner)?.name ?? ''} の勝ち！`;
  const won = mine && (team ? mine.team === result.winner : mine.plane === result.winner);
  return (
    <main className="home">
      <h1>{headline}</h1>
      {mine && result.winner >= 0 && <p className="lead">{won ? 'おめでとう！' : 'ざんねん…。次はきっと。'}</p>}
      {result.capitalHp && (
        <p className="score">
          <span style={{ color: css(TEAM_COLORS[0]!) }}>赤の首都 {Math.round(result.capitalHp[0] * 100)}%</span>　–　
          <span style={{ color: css(TEAM_COLORS[1]!) }}>{Math.round(result.capitalHp[1] * 100)}% 青の首都</span>
        </p>
      )}
      {team && !result.capitalHp && (
        <p className="score">
          <span style={{ color: css(TEAM_COLORS[0]!) }}>赤 {result.teamScores[0]}</span>　–　<span style={{ color: css(TEAM_COLORS[1]!) }}>{result.teamScores[1]} 青</span>
        </p>
      )}
      <section className="card">
        <h2>司令部からのひとこと</h2>
        <p className="comment">{result.comment || '（司令官が、報告書を読んでいます…）'}</p>
      </section>
      <section className="card">
        <table>
          <thead>
            <tr>
              <th>順位</th>
              <th>パイロット</th>
              <th>点</th>
              <th>撃墜</th>
              <th>てつだい</th>
              <th>地上の的</th>
              <th>落とされた</th>
              <th>失速</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r, i) => (
              <tr key={r.plane} className={r.plane === mine?.plane ? 'me' : ''}>
                <td>{i + 1}</td>
                <td>
                  <span className="swatch" style={{ background: css(team ? TEAM_COLORS[r.team]! : PLANE_COLORS[r.color]!) }} />
                  {r.name}
                </td>
                <td>
                  <b>{r.score}</b>
                </td>
                <td>{r.kills}</td>
                <td>{r.assists}</td>
                <td>{r.ground}</td>
                <td>{r.deaths}</td>
                <td>{r.stalls}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {result.awards.length > 0 && (
        <section className="card">
          <h2>賞</h2>
          <ul className="awards">
            {result.awards.map((a) => (
              <li key={a.title}>
                <b>{a.title}</b>　{a.name}　<span className="muted">{a.note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="row">
        {host ? (
          <button className="primary" onClick={() => conn.send({ t: 'again' })}>
            もう 1 回（ロビーにもどる）
          </button>
        ) : (
          <span className="muted">部屋主が次を始めるのを待っています…</span>
        )}
        <button onClick={onLeave}>部屋を出る</button>
      </div>
    </main>
  );
}
