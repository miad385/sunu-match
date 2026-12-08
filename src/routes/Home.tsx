import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { deleteDraft, listDrafts } from '../lib/fieldDraft'
import { supabase } from '../lib/supabase'
import type { Match } from '../lib/types'
import { useApp } from '../store'

const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: 'Brouillon', tone: 'border-white/15 bg-white/5 text-white/70' },
  recording: { label: 'Captation', tone: 'border-amber-400/35 bg-amber-500/15 text-amber-200' },
  uploaded: { label: 'Vidéo prête', tone: 'border-sky-400/35 bg-sky-500/15 text-sky-200' },
  processing: { label: 'Analyse IA…', tone: 'border-amber-400/40 bg-amber-500/15 text-amber-200' },
  ready: { label: 'Analysé', tone: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' },
  failed: { label: 'Échec', tone: 'border-red-400/40 bg-red-500/15 text-red-200' },
  archived: { label: 'Archivé', tone: 'border-white/15 bg-white/5 text-white/60' },
  cancelled: { label: 'Supprimé', tone: 'border-white/10 bg-white/5 text-white/60' },
}

interface MatchTeamSummary { match_id: string; side: 'A' | 'B'; label: string; color: string | null }
interface RecSummary { id: string; match_id: string; status: string; proxy_uri: string | null; raw_uri?: string | null }

/** Accueil connecté SUNU MATCH : matchs, aperçus vidéo/R2 et suppression propre. */
export default function Home() {
  const { session, offlineOwnerId } = useApp()
  const owner = session?.user.id ?? offlineOwnerId
  const [matches, setMatches] = useState<Match[]>([])
  const [teamsByMatch, setTeamsByMatch] = useState<Record<string, { A?: MatchTeamSummary; B?: MatchTeamSummary }>>({})
  const [recsByMatch, setRecsByMatch] = useState<Record<string, RecSummary[]>>({})
  const [credits, setCredits] = useState<number | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [draftRev, setDraftRev] = useState(0)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])

  const loadOnline = useCallback(async () => {
    if (!session || !online) return
    const { data } = await supabase
      .from('matches')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(30)
    const rows = (data ?? []) as Match[]
    setMatches(rows)
    if (rows.length) {
      const mIds = rows.map((m) => m.id)
      const [{ data: mt }, { data: recs }] = await Promise.all([
        supabase.from('match_teams').select('match_id, side, label, color').in('match_id', mIds),
        supabase.from('recordings').select('id, match_id, status, proxy_uri, raw_uri').in('match_id', mIds),
      ])
      const tMap: Record<string, { A?: MatchTeamSummary; B?: MatchTeamSummary }> = {}
      for (const row of (mt ?? []) as MatchTeamSummary[]) {
        tMap[row.match_id] ??= {}
        tMap[row.match_id][row.side] = row
      }
      setTeamsByMatch(tMap)
      const rMap: Record<string, RecSummary[]> = {}
      for (const r of (recs ?? []) as RecSummary[]) {
        rMap[r.match_id] ??= []
        rMap[r.match_id].push(r)
      }
      setRecsByMatch(rMap)
    } else {
      setTeamsByMatch({})
      setRecsByMatch({})
    }
    const { data: bal } = await supabase.rpc('credits_balance', { p_owner: session.user.id })
    setCredits(typeof bal === 'number' ? bal : null)
    setLoadedFor(session.user.id)
  }, [session, online])

  useEffect(() => {
    void loadOnline()
  }, [loadOnline])

  if (!owner) return null
  const onlineMatches = online && loadedFor === owner ? matches : []
  const ids = new Set(onlineMatches.map((m) => m.id))
  const drafts = listDrafts(owner).filter((d) => !ids.has(d.id) && draftRev >= 0)
  const readyCount = onlineMatches.filter((m) => m.status === 'ready').length

  async function removeMatch(matchId: string) {
    setDeleting(matchId)
    setErrorMsg(null)
    const { error } = await supabase.rpc('delete_my_match', { p_match_id: matchId })
    if (error) {
      setErrorMsg(error.message)
      setDeleting(null)
      return
    }
    deleteDraft(matchId)
    setConfirmDelete(null)
    setDeleting(null)
    setMatches((prev) => prev.filter((m) => m.id !== matchId))
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-white/10 bg-gradient-to-br from-emerald-950/60 via-card to-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300/90">
              SUNU MATCH · Espace Club &amp; Matchs
            </p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">Mes matchs</h1>
            <p className="mt-1 text-sm text-white/65">
              Filme au téléphone ou synchronise 2–3 caméras · sauvegarde Cloudflare R2 (5 Go) et analyse GPU.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/match/nouveau" className="btn-primary px-5">
              Nouveau match
            </Link>
            <Link to="/match/nouveau?demo=5m" className="btn-ghost px-4 text-xs sm:text-sm">
              Test rapide 5 min
            </Link>
            <Link to="/demo" className="btn-ghost px-4 text-xs sm:text-sm">
              Démo 4K / Radar
            </Link>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-xs sm:text-sm">
          <div className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5">
            <div className="text-white/55">Matchs actifs</div>
            <div className="mt-0.5 text-lg font-extrabold tabular-nums">{onlineMatches.length}</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5">
            <div className="text-white/55">Analyses prêtes</div>
            <div className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-300">{readyCount}</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5">
            <div className="text-white/55">Crédit IA</div>
            <div className="mt-0.5 text-lg font-extrabold tabular-nums">
              {credits !== null && online && loadedFor === owner ? `${Math.round(credits)} min` : '—'}
            </div>
          </div>
        </div>
      </section>

      {errorMsg && (
        <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/15 px-4 py-2 text-sm text-red-200">
          {errorMsg}
        </p>
      )}

      {drafts.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white/60">Brouillons sur cet appareil</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {drafts.map((d) => (
              <div key={d.id} className="card flex items-center justify-between gap-3">
                <Link
                  to={d.saved ? `/match/${d.id}/filmer` : `/match/nouveau?brouillon=${d.id}`}
                  className="min-w-0 flex-1"
                >
                  <div className="truncate font-semibold text-white">
                    {d.teams[0].label} – {d.teams[1].label}
                  </div>
                  <div className="mt-0.5 text-xs text-white/55">
                    {d.format} · {d.saved ? 'Prêt à filmer' : 'Brouillon local'}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    deleteDraft(d.id)
                    setDraftRev((v) => v + 1)
                  }}
                  className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-white/65 hover:border-red-400/50 hover:text-red-300"
                >
                  Supprimer
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {onlineMatches.length === 0 && drafts.length === 0 ? (
        <div className="card flex flex-col items-center justify-center gap-3 py-10 text-center">
          <p className="text-base font-semibold text-white/85">Aucun match pour l’instant.</p>
          <p className="max-w-md text-sm text-white/70">
            Crée un match en 30 secondes, puis envoie une vidéo (un extrait de 5 min suffit pour un premier essai) :
            tu reçois les stats, la vue 2D et la caméra qui suit le ballon.
          </p>
          <Link to="/match/nouveau" className="btn-primary min-h-[48px] px-6">Créer mon premier match</Link>
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/demo" className="btn-ghost min-h-[44px] px-4 text-sm">Voir un match analysé</Link>
            <Link to="/rejoindre" className="btn-ghost min-h-[44px] px-4 text-sm">J’ai un code de match</Link>
          </div>
        </div>
      ) : (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white/60">Tous mes matchs</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {onlineMatches.map((m) => {
              const teams = teamsByMatch[m.id] ?? {}
              const recs = recsByMatch[m.id] ?? []
              const hasR2 = recs.some((r) => r.raw_uri?.startsWith('r2://'))
              const hasVideo = recs.some((r) => r.proxy_uri || r.raw_uri)
              const st = STATUS_META[m.status] ?? { label: m.status, tone: 'border-white/15 bg-white/5 text-white/60' }
              const isConfirming = confirmDelete === m.id

              return (
                <article
                  key={m.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-4 transition-colors hover:border-pitch/45"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${st.tone}`}>
                        {st.label}
                      </span>
                      <span className="font-mono text-white/50">
                        {m.format} {hasR2 ? '· R2' : hasVideo ? '· Vidéo' : ''}
                      </span>
                    </div>

                    <Link to={`/match/${m.id}`} className="block space-y-1">
                      <div className="flex items-center justify-between gap-2 text-sm font-bold">
                        <span className="flex items-center gap-1.5 truncate">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: teams.A?.color ?? '#22c55e' }} />
                          <span className="truncate">{teams.A?.label ?? 'Équipe A'}</span>
                        </span>
                        <span className="tabular-nums text-base">{m.score_a}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm font-bold">
                        <span className="flex items-center gap-1.5 truncate">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: teams.B?.color ?? '#3b82f6' }} />
                          <span className="truncate">{teams.B?.label ?? 'Équipe B'}</span>
                        </span>
                        <span className="tabular-nums text-base">{m.score_b}</span>
                      </div>
                    </Link>

                    <p className="text-xs text-white/50">
                      {m.kickoff_at
                        ? new Date(m.kickoff_at).toLocaleString('fr-FR')
                        : new Date(m.created_at).toLocaleDateString('fr-FR')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                    <Link to={`/match/${m.id}`} className="btn-primary px-3.5 py-1.5 text-xs">
                      Ouvrir
                    </Link>
                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deleting === m.id}
                          onClick={() => void removeMatch(m.id)}
                          className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500"
                        >
                          {deleting === m.id ? '…' : 'Confirmer'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(null)}
                          className="rounded-lg border border-white/15 px-2 py-1 text-xs text-white/70"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(m.id)}
                        className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/60 hover:border-red-400/50 hover:text-red-300"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
