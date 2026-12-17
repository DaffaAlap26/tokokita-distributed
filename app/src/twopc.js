// Koordinator Two-Phase Commit (2PC) memakai PREPARE TRANSACTION milik PostgreSQL.
//
//   Fase 1 (voting) : tiap partisipan BEGIN -> kerja -> PREPARE TRANSACTION 'gid'
//   Titik commit    : keputusan COMMIT ditulis ke log koordinator (fsync)
//   Fase 2 (commit) : COMMIT PREPARED 'gid' di semua partisipan
//
// Penanganan kegagalan:
//   - Partisipan gagal sebelum/ saat prepare  -> ABORT: ROLLBACK (PREPARED) di semua partisipan.
//   - Koordinator crash SETELAH prepare, SEBELUM keputusan -> transaksi "in-doubt";
//     recovery memakai aturan presumed-abort -> ROLLBACK PREPARED.
//   - Koordinator crash / shard down SETELAH keputusan COMMIT -> recovery mengulang COMMIT PREPARED
//     sampai berhasil (keputusan tidak boleh berubah).
const cfg = require('./config');
const { shards, isConnectionError } = require('./db');
const { DurableLog } = require('./util');

const log = new DurableLog('2pc-coordinator.log');
const active = new Set(); // gid yang sedang diproses koordinator (jangan disentuh recovery)

class SimulatedCrash extends Error {
  constructor(point) {
    super(`simulasi crash koordinator pada titik: ${point}`);
    this.point = point;
  }
}

/**
 * @param {string} gid  id global transaksi
 * @param {Array<{shard, work: (client) => Promise<void>, label: string}>} participants
 * @param {{fail?: string}} opts  injeksi kegagalan:
 *    'participant_abort'   -> partisipan terakhir menolak (vote NO) saat fase 1
 *    'crash_after_prepare' -> koordinator mati setelah semua PREPARE, sebelum keputusan
 *    'crash_after_commit_decision' -> koordinator mati setelah log COMMIT, sebelum COMMIT PREPARED kedua
 */
async function run2PC(gid, participants, opts = {}) {
  const fail = opts.fail;
  const ordered = [...participants].sort((a, b) => a.shard.index - b.shard.index); // urutan global -> cegah deadlock terdistribusi
  const shardNames = ordered.map((p) => p.shard.name);
  const timeline = [];
  const step = (s) => timeline.push(s);
  const held = []; // {p, client, prepared}

  active.add(gid);
  log.append({ gid, state: 'BEGIN', shards: shardNames });
  step(`BEGIN di ${shardNames.join(', ')}`);

  let decided = false;
  let errored = false;
  try {
    // ---------- FASE 1: PREPARE ----------
    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i];
      const client = await p.shard.pool.connect();
      const h = { p, client, prepared: false };
      held.push(h);
      await client.query("SET lock_timeout = '2s'");
      await client.query('BEGIN');
      await p.work(client);
      if (fail === 'participant_abort' && i === ordered.length - 1) {
        throw new Error(`${p.shard.name} vote NO (injeksi kegagalan)`);
      }
      await client.query(`PREPARE TRANSACTION '${gid}'`);
      h.prepared = true;
      step(`PREPARED ${p.shard.name} (${p.label})`);
    }
    log.append({ gid, state: 'PREPARED', shards: shardNames });

    if (fail === 'crash_after_prepare') throw new SimulatedCrash('setelah PREPARE, sebelum keputusan');

    // ---------- TITIK COMMIT ----------
    log.append({ gid, state: 'COMMIT', shards: shardNames });
    decided = true;
    step('KEPUTUSAN: COMMIT (tercatat di log koordinator)');

    // ---------- FASE 2: COMMIT PREPARED ----------
    for (let i = 0; i < held.length; i++) {
      if (fail === 'crash_after_commit_decision' && i === 1) {
        throw new SimulatedCrash('setelah keputusan COMMIT, sebelum COMMIT PREPARED semua partisipan');
      }
      await held[i].client.query(`COMMIT PREPARED '${gid}'`);
      step(`COMMIT PREPARED ${held[i].p.shard.name}`);
    }
    log.append({ gid, state: 'DONE' });
    return { gid, status: 'COMMITTED', timeline };
  } catch (err) {
    errored = true;
    if (err instanceof SimulatedCrash) {
      step(err.message);
      log.append({ gid, state: 'COORDINATOR_CRASH', point: err.point });
      return {
        gid,
        status: decided ? 'IN_DOUBT_WILL_COMMIT' : 'IN_DOUBT_WILL_ABORT',
        note: 'transaksi menggantung di shard; recovery akan menyelesaikannya (lihat /admin/2pc)',
        timeline,
      };
    }
    if (decided) {
      // Shard mati di fase 2: keputusan tetap COMMIT, recovery akan mengulang.
      step(`fase 2 tertunda: ${err.message}`);
      log.append({ gid, state: 'COMMIT_PENDING', error: err.message });
      return { gid, status: 'COMMITTED_PENDING', note: 'akan diselesaikan recovery', timeline };
    }
    // Belum ada keputusan -> ABORT semua.
    log.append({ gid, state: 'ABORT', reason: err.message });
    step(`ABORT: ${err.message}`);
    for (const h of held) {
      try {
        await h.client.query(h.prepared ? `ROLLBACK PREPARED '${gid}'` : 'ROLLBACK');
        step(`ROLLBACK ${h.p.shard.name}`);
      } catch (e) {
        step(`ROLLBACK ${h.p.shard.name} tertunda (${e.message})`);
      }
    }
    const e = new Error(err.message);
    e.status = err.status || (err.business ? 409 : isConnectionError(err) ? 503 : 500);
    e.details = { gid, status: 'ABORTED', timeline };
    throw e;
  } finally {
    for (const h of held) h.client.release(errored ? true : undefined); // sesi dilepas; transaksi PREPARED tetap hidup di server
    active.delete(gid);
  }
}

/**
 * Selesaikan transaksi in-doubt berdasarkan log koordinator.
 * Keputusan COMMIT di log langsung dituntaskan. Tanpa keputusan COMMIT (presumed abort),
 * transaksi baru di-ROLLBACK setelah berumur >= graceMs, agar koordinator yang hanya lambat
 * tidak dibatalkan. Recovery manual memakai graceMs = 0.
 */
async function recover({ graceMs = cfg.presumedAbortAfterMs } = {}) {
  const decisions = new Map();
  for (const r of log.readAll()) {
    if (r.state === 'COMMIT') decisions.set(r.gid, 'COMMIT');
    else if (r.state === 'ABORT' && !decisions.has(r.gid)) decisions.set(r.gid, 'ABORT');
  }
  const actions = [];
  await Promise.all(
    shards.map(async (s) => {
      let rows;
      try {
        ({ rows } = await s.pool.query(
          "SELECT gid, extract(epoch FROM now() - prepared) * 1000 AS age_ms FROM pg_prepared_xacts WHERE database = current_database() AND gid LIKE 'tk_%'"
        ));
      } catch (e) {
        actions.push({ shard: s.name, error: `tidak bisa dihubungi: ${e.message}` });
        return;
      }
      for (const { gid, age_ms: ageMs } of rows) {
        if (active.has(gid)) continue;
        const verdict = decisions.get(gid) === 'COMMIT' ? 'COMMIT' : 'ROLLBACK'; // presumed abort
        if (verdict === 'ROLLBACK' && Number(ageMs) < graceMs) {
          actions.push({ shard: s.name, gid, waiting: `presumed abort dalam ${Math.ceil((graceMs - ageMs) / 1000)} dtk` });
          continue;
        }
        try {
          await s.pool.query(`${verdict} PREPARED '${gid}'`);
          actions.push({ shard: s.name, gid, action: `${verdict} PREPARED` });
          log.append({ gid, state: 'RECOVERED', shard: s.name, action: verdict });
        } catch (e) {
          actions.push({ shard: s.name, gid, error: e.message });
        }
      }
    })
  );
  return actions;
}

async function pending() {
  return Promise.all(
    shards.map(async (s) => {
      try {
        const { rows } = await s.pool.query(
          "SELECT gid, prepared FROM pg_prepared_xacts WHERE database = current_database() ORDER BY prepared"
        );
        return { shard: s.name, prepared: rows };
      } catch (e) {
        return { shard: s.name, error: e.message };
      }
    })
  );
}

function startRecoveryLoop() {
  const t = setInterval(() => {
    recover()
      .then((a) => {
        const done = a.filter((x) => x.action);
        if (done.length) console.log('[2pc-recovery]', JSON.stringify(done));
      })
      .catch((e) => console.warn('[2pc-recovery] error', e.message));
  }, cfg.recoveryIntervalMs);
  t.unref();
}

module.exports = { run2PC, recover, pending, startRecoveryLoop, log };
