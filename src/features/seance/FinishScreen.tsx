import { useMemo, useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { db } from '../../db/schema';
import { reporterDansRoutine, terminer } from '../../domain/blocs';
import { fmtDuree, fmtKg, fmtSerie, pluriel } from '../../domain/format';
import { cible, indexSeances, meilleureSerie, recordsDe, seriesComptees } from '../../domain/progres';
import { compte, seriesSeance, volumeSeance } from '../../domain/stats';
import { useCatalogue, useRoutines, useWorkouts } from '../../state/data';
import { draftStore, useDraft, useDraftCharge } from '../../state/draft';
import { Icon } from '../../ui/Icon';
import { NumberField } from '../../ui/NumberField';
import { toast } from '../../ui/toast';

export function FinishScreen() {
  const draft = useDraft();
  const charge = useDraftCharge();
  const catalogue = useCatalogue();
  const routines = useRoutines();
  const workouts = useWorkouts();
  const [, naviguer] = useLocation();

  // l'heure de fin est figée à l'arrivée sur l'écran : relire son résumé n'allonge pas la séance
  const [arrivee] = useState(() => Date.now());
  // undefined = pas encore touché : la valeur vient du brouillon, chargé parfois après le premier rendu (app rouverte ici)
  const [titreSaisi, setTitre] = useState<string | undefined>(undefined);
  const [noteSaisie, setNote] = useState<string | undefined>(undefined);
  const [minutesSaisies, setMinutes] = useState<number | null | undefined>(undefined);
  const [reporter, setReporter] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [edition, setEdition] = useState(false);

  const routine = useMemo(() => routines?.find((r) => r.id === draft?.routineId), [routines, draft?.routineId]);

  const bilan = useMemo(() => {
    if (!draft || !workouts || !catalogue) return null;
    const passees = indexSeances(workouts, draft.debut);
    const records: { nom: string; serie: string }[] = [];
    const prochaines: { nom: string; serie: string }[] = [];
    for (const b of draft.exercises) {
      const kind = catalogue.kindDe(b.exerciseId);
      const seances = passees.get(b.exerciseId) ?? [];
      const passe = seriesComptees(seances);
      const faites = b.sets.filter(compte);
      const battues = b.sets.filter((s, i) => recordsDe(s, [...passe, ...b.sets.slice(0, i).filter(compte)], kind).length > 0);
      const m = meilleureSerie(battues, kind);
      if (m) records.push({ nom: catalogue.nomDe(b.exerciseId), serie: fmtSerie(m, kind) });
      const c = faites.length ? cible(b, [{ debut: draft.debut, sets: b.sets.filter((s) => s.done) }, ...seances], kind) : null;
      if (c) prochaines.push({ nom: catalogue.nomDe(b.exerciseId), serie: fmtSerie({ kg: c.kg, reps: c.reps }, kind) });
    }
    const avant = draft.routineId ? workouts.filter((w) => w.routineId === draft.routineId && w.debut < draft.debut).sort((a, b) => b.debut - a.debut)[0] : undefined;
    const ecart = avant ? volumeSeance(draft, catalogue.kindDe) - volumeSeance(avant, catalogue.kindDe) : null;
    return { records, prochaines, ecart };
  }, [draft, workouts, catalogue]);

  if (!charge || !catalogue) return null;
  if (!draft) return <Redirect to="/" replace />;

  const titre = titreSaisi ?? draft.titre;
  const note = noteSaisie ?? draft.note;
  const minutes = minutesSaisies === undefined ? Math.max(1, Math.round((arrivee - draft.debut) / 60000)) : minutesSaisies;

  const faites = seriesSeance({ exercises: draft.exercises.map((b) => ({ ...b, sets: b.sets.filter((s) => s.done) })) });
  const toutes = draft.exercises.reduce((t, b) => t + b.sets.length, 0);
  const cochees = draft.exercises.reduce((t, b) => t + b.sets.filter((s) => s.done).length, 0);
  const oubliees = toutes - cochees;
  const duree = minutes ?? 0;

  async function enregistrer() {
    if (!draft || envoi) return;
    const w = terminer(draft, draft.debut + Math.max(1, duree) * 60000, titre, note);
    if (!w) return;
    setEnvoi(true);
    try {
      await db.workouts.add(w);
      if (reporter && routine) await db.routines.put(reporterDansRoutine(routine, w, Date.now()));
      draftStore.set(null);
      toast('Séance enregistrée');
      naviguer('/', { replace: true });
    } catch (e) {
      console.error(e);
      setEnvoi(false);
      toast("La séance n'a pas pu être enregistrée. Elle reste en cours : réessaie.", true);
    }
  }

  return (
    <div className="page page--plein">
      <header className="barre">
        <button type="button" className="iconbtn" onClick={() => window.history.back()} aria-label="Revenir à la séance">
          <Icon name="retour" />
        </button>
        <span className="barre__titre">Terminer la séance</span>
        <span className="barre__vide" />
      </header>

      {cochees === 0 ? (
        <div className="vide">
          <p>Aucune série n'est cochée. Valide au moins une série pour enregistrer cette séance, ou abandonne-la depuis l'écran précédent.</p>
          <button type="button" className="btn btn--soft" onClick={() => window.history.back()}>
            Revenir à la séance
          </button>
        </div>
      ) : (
        <>
          <div className="bilan__tete">
            <h2>{titre || 'Séance'}</h2>
            <button type="button" className="btn btn--discret btn--sm" aria-expanded={edition} onClick={() => setEdition((e) => !e)}>
              {edition ? 'Fermer' : 'Modifier'}
            </button>
          </div>

          {edition && (
            <div className="formulaire">
              <label className="champ">
                <span>Titre</span>
                <input className="saisie" type="text" value={titre} maxLength={60} onChange={(e) => setTitre(e.currentTarget.value)} />
              </label>
              <label className="champ">
                <span>Durée, en minutes</span>
                <NumberField className="saisie" value={minutes} onChange={setMinutes} label="Durée en minutes" max={600} />
              </label>
            </div>
          )}

          <dl className="compteurs">
            <div>
              <dt>Durée</dt>
              <dd>{fmtDuree(duree)}</dd>
            </div>
            <div>
              <dt>Volume</dt>
              <dd>
                {fmtKg(volumeSeance(draft, catalogue.kindDe))}
                {bilan?.ecart ? <small className={bilan.ecart > 0 ? 'ecart ecart--plus' : 'ecart'}> {bilan.ecart > 0 ? '+' : '−'}{fmtKg(Math.abs(Math.round(bilan.ecart)))}</small> : null}
              </dd>
            </div>
            <div>
              <dt>Séries</dt>
              <dd>{faites}</dd>
            </div>
          </dl>

          {bilan && bilan.records.length > 0 && (
            <section className="bilan">
              <h3 className="bilan__titre bilan__titre--record">{pluriel(bilan.records.length, 'record battu', 'records battus')}</h3>
              <ul>
                {bilan.records.map((r) => (
                  <li key={r.nom}>
                    <span>{r.nom}</span>
                    <strong>{r.serie}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {bilan && bilan.prochaines.length > 0 && (
            <section className="bilan">
              <h3 className="bilan__titre">Prochaine fois</h3>
              <ul>
                {bilan.prochaines.map((r) => (
                  <li key={r.nom}>
                    <span>{r.nom}</span>
                    <strong>{r.serie}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="formulaire">
            <label className="champ">
              <span>Note</span>
              <textarea
                className="saisie saisie--zone"
                value={note}
                rows={2}
                maxLength={500}
                placeholder="Forme du jour, douleur, à retenir"
                onChange={(e) => setNote(e.currentTarget.value)}
              />
            </label>

            {routine && (
              <label className={`case case--carte${reporter ? ' case--faite' : ''}`}>
                <input type="checkbox" checked={reporter} onChange={() => setReporter((r) => !r)} />
                <span className="case__boite">
                  <Icon name="coche" size={16} />
                </span>
                <span>
                  Reporter ces charges dans la routine « {routine.titre} »<small>La prochaine fois, elles seront déjà remplies.</small>
                </span>
              </label>
            )}

            {oubliees > 0 && (
              <p className="avis">
                {pluriel(oubliees, 'série non cochée', 'séries non cochées')} : {oubliees > 1 ? 'elles ne seront pas enregistrées' : 'elle ne sera pas enregistrée'}.
              </p>
            )}
          </div>

          <div className="pied-fixe">
            <button type="button" className="btn btn--primary btn--bloc" disabled={envoi || duree < 1} onClick={enregistrer}>
              Enregistrer la séance
            </button>
          </div>
        </>
      )}
    </div>
  );
}
